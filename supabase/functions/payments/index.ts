// Loopr payments: one Supabase Edge Function that talks to Stripe.
// Needs one secret in Supabase (Edge Functions > Secrets): STRIPE_SECRET_KEY = your Stripe key (sk_test_... while testing).
// The app calls it with { action, ... } while the user is logged in.
//
//   pay            golfer, after a caddie accepts: open Stripe's pay page     -> { url }
//                  (method: 'card' = card, Apple Pay, Google Pay; 'cashapp' = Cash App Pay)
//   pay-status     golfer, back from Stripe: confirm the payment              -> { paid }
//   tip            golfer, after the round: charge the tip                    -> { status } or { url }
//   tip-status     golfer, back from Stripe's tip page                        -> { paid }
//   cancel         golfer: cancel a round; refunds it if it was paid          -> { refunded }
//   payout-setup   approved caddie: open Stripe's payout sign-up              -> { url }
//   payout-status  caddie: check whether payouts are ready                    -> { ready }
//
// Money: the caddie's Stripe account gets 75% of the rate (Loopr keeps the 25% owner cut as the
// application fee) and 100% of the tip. If the caddie hasn't set up payouts yet, the money stays
// in Loopr's Stripe balance and the payment is marked "held" so it can be paid out later.
// Stripe's processing fee comes out of Loopr's share.
import Stripe from 'npm:stripe@17.7.0';
import { createClient } from 'npm:@supabase/supabase-js@2.120.1';

const stripe = new Stripe(Deno.env.get('STRIPE_SECRET_KEY') ?? '', { httpClient: Stripe.createFetchHttpClient() });
const URL_ = Deno.env.get('SUPABASE_URL')!;
const pick = (name: string) => { try { return JSON.parse(Deno.env.get(name) ?? '{}').default as string | undefined; } catch { return undefined; } };
const PUBLIC_KEY = pick('SUPABASE_PUBLISHABLE_KEYS') ?? Deno.env.get('SUPABASE_ANON_KEY')!;
const SECRET_KEY = pick('SUPABASE_SECRET_KEYS') ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const admin = createClient(URL_, SECRET_KEY, { auth: { persistSession: false } });

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
class Oops extends Error { constructor(msg: string, public status = 400) { super(msg); } }
const cents = (n: number | string) => Math.round(Number(n) * 100);

// Where Stripe sends people back to. Only https sites (or localhost while developing).
function backTo(origin: unknown, path: string): string {
  const o = String(origin ?? '');
  if (!/^https:\/\/[a-z0-9.-]+$/i.test(o) && !/^http:\/\/localhost(:\d+)?$/.test(o)) throw new Oops('bad return address');
  return o + path;
}

async function profileOf(id: string) {
  const { data, error } = await admin.from('profiles').select('*').eq('id', id).single();
  if (error) throw new Oops(error.message, 500);
  return data;
}

async function customerFor(userId: string, email: string | undefined) {
  const p = await profileOf(userId);
  if (p.stripe_customer_id) return p.stripe_customer_id as string;
  const c = await stripe.customers.create({ email, name: p.full_name ?? undefined, metadata: { loopr_user: userId } });
  await admin.from('profiles').update({ stripe_customer_id: c.id }).eq('id', userId);
  return c.id;
}

type Kind = 'round' | 'tip';
type BookingRow = {
  id: number; golfer_id: string; caddie_id: string | null; status: string; service: string;
  rate: number; tip: number; owner_cut: number; paid_at: string | null; courses?: { name: string } | null;
};

async function bookingFor(userId: string, bookingId: number) {
  const { data: b, error } = await admin.from('bookings').select('*, courses(name)').eq('id', bookingId).single();
  if (error || !b) throw new Oops('booking not found', 404);
  if (b.golfer_id !== userId) throw new Oops('not your booking', 403);
  return b as BookingRow;
}

// Money goes to the caddie's Stripe account when their payouts are set up.
async function routing(b: { caddie_id: string | null; owner_cut: number }, kind: Kind) {
  const caddie = b.caddie_id ? await profileOf(b.caddie_id) : null;
  if (!caddie?.stripe_account_id || !caddie.payouts_ready) return { toCaddie: false, extra: {} };
  return {
    toCaddie: true,
    extra: {
      transfer_data: { destination: caddie.stripe_account_id as string },
      ...(kind === 'round' ? { application_fee_amount: cents(b.owner_cut) } : {}),
    },
  };
}

// Stripe's hosted page: shows Apple Pay / Google Pay on devices that have them and card entry, or Cash App Pay.
async function checkout(userId: string, email: string | undefined, b: BookingRow, kind: Kind, method: string, origin: unknown) {
  const amount = kind === 'round' ? Number(b.rate) : Number(b.tip);
  const course = b.courses?.name ?? 'golf';
  const what = kind === 'tip' ? `Tip for your ${b.service === 'forecaddie' ? 'forecaddie' : 'caddie'}` :
    `${b.service === 'forecaddie' ? 'Forecaddie' : 'Caddie'} at ${course}`;
  const { extra } = await routing(b, kind);
  const customer = await customerFor(userId, email);
  const back = `/round/${b.id}?${kind === 'tip' ? 'tipped' : 'paid'}=1`;
  const session = await stripe.checkout.sessions.create({
    mode: 'payment',
    customer,
    payment_method_types: method === 'cashapp' ? ['cashapp'] : ['card'],
    line_items: [{ quantity: 1, price_data: { currency: 'usd', unit_amount: cents(amount), product_data: { name: `Loopr: ${what}` } } }],
    payment_intent_data: {
      ...(kind === 'round' && method !== 'cashapp' ? { setup_future_usage: 'off_session' as const } : {}),
      metadata: { booking_id: String(b.id), kind },
      ...extra,
    },
    metadata: { booking_id: String(b.id), kind },
    success_url: backTo(origin, back),
    cancel_url: backTo(origin, `/round/${b.id}`),
  });
  await admin.from('payments').upsert({
    booking_id: b.id, kind, amount, status: 'held', checkout_session: session.id, error: 'waiting for payment',
  }, { onConflict: 'booking_id,kind' });
  return session.url!;
}

// After Stripe sends the golfer back (or any time later): is it paid?
async function confirm(b: BookingRow, kind: Kind) {
  const { data: pay } = await admin.from('payments').select('*').eq('booking_id', b.id).eq('kind', kind).maybeSingle();
  if (!pay) return false;
  if (pay.status === 'charged' || (pay.status === 'held' && !pay.error)) return true;
  if (!pay.checkout_session) return false;
  const session = await stripe.checkout.sessions.retrieve(pay.checkout_session, { expand: ['payment_intent'] });
  if (session.payment_status !== 'paid') return false;
  const pi = session.payment_intent as Stripe.PaymentIntent;
  await admin.from('payments').update({
    status: pi.transfer_data ? 'charged' : 'held', stripe_payment_intent: pi.id, error: null,
  }).eq('id', pay.id);
  if (kind === 'round') {
    await admin.from('bookings').update({ paid_at: new Date().toISOString() }).eq('id', b.id).is('paid_at', null);
    // Remember the card / wallet for the tip.
    if (pi.payment_method && typeof session.customer === 'string') {
      await stripe.customers.update(session.customer, { invoice_settings: { default_payment_method: pi.payment_method as string } }).catch(() => {});
    }
  }
  return true;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    if (!Deno.env.get('STRIPE_SECRET_KEY')) throw new Oops('Stripe is not set up yet (missing STRIPE_SECRET_KEY)', 500);
    const auth = req.headers.get('Authorization') ?? '';
    const asUser = createClient(URL_, PUBLIC_KEY, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
    const { data: { user } } = await asUser.auth.getUser(auth.replace(/^Bearer /, ''));
    if (!user) throw new Oops('please log in again', 401);
    const body = await req.json().catch(() => ({}));

    switch (body.action) {
      case 'pay': {
        const b = await bookingFor(user.id, Number(body.booking_id));
        if (b.paid_at) return reply({ paid: true });
        if (b.status !== 'claimed' || !b.caddie_id) throw new Oops('you can pay once a caddie accepts');
        return reply({ url: await checkout(user.id, user.email, b, 'round', String(body.method ?? 'card'), body.origin) });
      }
      case 'pay-status': {
        const b = await bookingFor(user.id, Number(body.booking_id));
        return reply({ paid: !!b.paid_at || await confirm(b, 'round') });
      }
      case 'tip': {
        const b = await bookingFor(user.id, Number(body.booking_id));
        if (b.status !== 'completed') throw new Oops('you can tip once the round is complete');
        if (Number(b.tip) <= 0) return reply({ status: 'no tip' });
        const { data: done } = await admin.from('payments').select('status, error').eq('booking_id', b.id).eq('kind', 'tip').maybeSingle();
        if (done && !done.error) return reply({ status: done.status });
        // Try the card / wallet they paid with; if that can't be charged again, open Stripe's page.
        const golfer = await profileOf(user.id);
        const customer = golfer.stripe_customer_id ? await stripe.customers.retrieve(golfer.stripe_customer_id) as Stripe.Customer : null;
        const pm = customer?.invoice_settings?.default_payment_method as string | null | undefined;
        if (customer && pm) {
          try {
            const { toCaddie, extra } = await routing(b, 'tip');
            const pi = await stripe.paymentIntents.create({
              amount: cents(b.tip), currency: 'usd', customer: customer.id, payment_method: pm, off_session: true, confirm: true,
              description: `Loopr tip at ${b.courses?.name ?? 'golf'}`, metadata: { booking_id: String(b.id), kind: 'tip' }, ...extra,
            }, { idempotencyKey: `loopr-${b.id}-tip-${cents(b.tip)}` });
            if (pi.status === 'succeeded') {
              const status = toCaddie ? 'charged' : 'held';
              await admin.from('payments').upsert({ booking_id: b.id, kind: 'tip', amount: b.tip, status, stripe_payment_intent: pi.id, error: null },
                { onConflict: 'booking_id,kind' });
              return reply({ status });
            }
          } catch { /* fall through to the pay page */ }
        }
        return reply({ url: await checkout(user.id, user.email, b, 'tip', 'card', body.origin) });
      }
      case 'tip-status': {
        const b = await bookingFor(user.id, Number(body.booking_id));
        return reply({ paid: await confirm(b, 'tip') });
      }
      case 'cancel': {
        const b = await bookingFor(user.id, Number(body.booking_id));
        if (!['open', 'claimed'].includes(b.status)) throw new Oops('this round can no longer be cancelled');
        let refunded = false;
        if (b.paid_at) {
          const { data: pay } = await admin.from('payments').select('*').eq('booking_id', b.id).eq('kind', 'round').maybeSingle();
          if (pay?.stripe_payment_intent) {
            const pi = await stripe.paymentIntents.retrieve(pay.stripe_payment_intent);
            await stripe.refunds.create({
              payment_intent: pi.id,
              ...(pi.transfer_data ? { reverse_transfer: true, refund_application_fee: true } : {}),
            }, { idempotencyKey: `loopr-${b.id}-refund` });
            await admin.from('payments').update({ status: 'refunded' }).eq('id', pay.id);
            refunded = true;
          }
        }
        await admin.from('bookings').update({ status: 'cancelled' }).eq('id', b.id);
        return reply({ refunded });
      }
      case 'payout-setup': {
        const { data: app } = await admin.from('caddie_applications').select('status').eq('user_id', user.id).maybeSingle();
        if (app?.status !== 'approved') throw new Oops('only approved caddies can set up payouts', 403);
        const p = await profileOf(user.id);
        let account = p.stripe_account_id as string | null;
        if (!account) {
          // Stripe wants new connected accounts made with its Accounts v2 API; the v1 calls below work with them.
          const res = await fetch('https://api.stripe.com/v2/core/accounts', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${Deno.env.get('STRIPE_SECRET_KEY')}`,
              'Stripe-Version': '2026-12-16.endive',
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              contact_email: user.email,
              display_name: p.full_name ?? undefined,
              identity: { country: 'US' },
              dashboard: 'express',
              defaults: { responsibilities: { fees_collector: 'application', losses_collector: 'application' } },
              configuration: { recipient: { capabilities: { stripe_balance: { stripe_transfers: { requested: true } } } } },
              metadata: { loopr_user: user.id },
            }),
          });
          const a = await res.json();
          if (!res.ok || !a.id) throw new Oops(`Stripe couldn't create the payout account: ${a?.error?.message ?? res.status}`, 502);
          account = a.id as string;
          await admin.from('profiles').update({ stripe_account_id: account }).eq('id', user.id);
        }
        const link = await stripe.accountLinks.create({
          account,
          type: 'account_onboarding',
          refresh_url: backTo(body.origin, '/caddie-loops?payouts=retry'),
          return_url: backTo(body.origin, '/caddie-loops?payouts=done'),
        });
        return reply({ url: link.url });
      }
      case 'payout-status': {
        const p = await profileOf(user.id);
        if (!p.stripe_account_id) return reply({ ready: false, started: false });
        const a = await stripe.accounts.retrieve(p.stripe_account_id);
        const ready = a.capabilities?.transfers === 'active';
        if (ready !== p.payouts_ready) await admin.from('profiles').update({ payouts_ready: ready }).eq('id', user.id);
        return reply({ ready, started: true });
      }
      default:
        throw new Oops('unknown action');
    }
  } catch (e) {
    const status = e instanceof Oops ? e.status : 500;
    return reply({ error: (e as Error).message }, status);
  }
});
