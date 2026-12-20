// Loopr payments: one Supabase Edge Function that talks to Stripe.
// Needs one secret in Supabase (Edge Functions > Secrets): STRIPE_SECRET_KEY = your Stripe key (sk_test_... while testing).
// The app calls it with { action, ... } while the user is logged in.
//
//   card-setup     golfer: open Stripe's page to save a card            -> { url }
//   card-status    golfer: read the saved card back from Stripe          -> { brand, last4 }
//   charge         golfer or caddie, after the round: charge the rate    -> { status }
//   tip            golfer, after the round: charge the tip               -> { status }
//   payout-setup   approved caddie: open Stripe's payout sign-up         -> { url }
//   payout-status  caddie: check whether payouts are ready               -> { ready }
//
// Money: the caddie's Stripe account gets 75% of the rate (Loopr keeps the 25% owner cut as the
// application fee) and 100% of the tip. If the caddie hasn't set up payouts yet, the charge stays
// in Loopr's Stripe balance and is marked "held" so it can be paid out later.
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

const withParam = (path: string, p: string) => path + (path.includes('?') ? '&' : '?') + p;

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

async function charge(userId: string, bookingId: number, kind: 'round' | 'tip') {
  const { data: b, error } = await admin.from('bookings').select('*').eq('id', bookingId).single();
  if (error || !b) throw new Oops('booking not found', 404);
  if (kind === 'round' && userId !== b.golfer_id && userId !== b.caddie_id) throw new Oops('not your booking', 403);
  if (kind === 'tip' && userId !== b.golfer_id) throw new Oops('only the golfer can tip', 403);
  if (b.status !== 'completed') throw new Oops('the round is not complete yet');
  const amount = kind === 'round' ? Number(b.rate) : Number(b.tip);
  if (amount <= 0) return { status: 'nothing to charge' };

  const { data: done } = await admin.from('payments').select('status').eq('booking_id', bookingId).eq('kind', kind).maybeSingle();
  if (done && done.status !== 'failed') return { status: done.status };

  const golfer = await profileOf(b.golfer_id);
  if (!golfer.stripe_customer_id) throw new Oops('the golfer has no card on file');
  const customer = await stripe.customers.retrieve(golfer.stripe_customer_id) as Stripe.Customer;
  const pm = customer.invoice_settings?.default_payment_method as string | null;
  if (!pm) throw new Oops('the golfer has no card on file');
  const caddie = b.caddie_id ? await profileOf(b.caddie_id) : null;
  const toCaddie = caddie?.stripe_account_id && caddie.payouts_ready;

  const course = (await admin.from('courses').select('name').eq('id', b.course_id).single()).data?.name ?? 'golf';
  let status: 'charged' | 'held' | 'failed' = 'failed';
  let intentId: string | null = null;
  let err: string | null = null;
  try {
    const pi = await stripe.paymentIntents.create({
      amount: cents(amount),
      currency: 'usd',
      customer: customer.id,
      payment_method: pm,
      off_session: true,
      confirm: true,
      description: `Loopr ${kind === 'tip' ? 'tip' : b.service === 'forecaddie' ? 'forecaddie' : 'caddie'} at ${course}`,
      metadata: { booking_id: String(bookingId), kind },
      ...(toCaddie ? {
        transfer_data: { destination: caddie.stripe_account_id },
        ...(kind === 'round' ? { application_fee_amount: cents(b.owner_cut) } : {}),
      } : {}),
    }, { idempotencyKey: `loopr-${bookingId}-${kind}` });
    intentId = pi.id;
    status = pi.status === 'succeeded' ? (toCaddie ? 'charged' : 'held') : 'failed';
    if (status === 'failed') err = `payment ${pi.status}`;
  } catch (e) {
    err = (e as Error).message;
  }
  await admin.from('payments').upsert({
    booking_id: bookingId, kind, amount, status, stripe_payment_intent: intentId, error: err,
  }, { onConflict: 'booking_id,kind' });
  if (status === 'failed') throw new Oops(`card was not charged: ${err}`, 402);
  return { status };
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
      case 'card-setup': {
        // Where to come back to in the app (the booking screen or Account). Only app paths.
        const path = typeof body.return_path === 'string' && /^\/[A-Za-z0-9\/_\-?=&.]*$/.test(body.return_path) ? body.return_path : '/account';
        const customer = await customerFor(user.id, user.email);
        const session = await stripe.checkout.sessions.create({
          mode: 'setup',
          currency: 'usd',
          customer,
          payment_method_types: ['card'],
          success_url: backTo(body.origin, withParam(path, 'card=done')),
          cancel_url: backTo(body.origin, path),
        });
        return reply({ url: session.url });
      }
      case 'card-status': {
        const p = await profileOf(user.id);
        if (!p.stripe_customer_id) return reply({ brand: null, last4: null });
        const list = await stripe.paymentMethods.list({ customer: p.stripe_customer_id, type: 'card', limit: 1 });
        const card = list.data[0];
        if (!card) return reply({ brand: null, last4: null });
        await stripe.customers.update(p.stripe_customer_id, { invoice_settings: { default_payment_method: card.id } });
        await admin.from('profiles').update({ card_brand: card.card?.brand ?? 'card', card_last4: card.card?.last4 ?? '????' }).eq('id', user.id);
        return reply({ brand: card.card?.brand, last4: card.card?.last4 });
      }
      case 'charge':
        return reply(await charge(user.id, Number(body.booking_id), 'round'));
      case 'tip':
        return reply(await charge(user.id, Number(body.booking_id), 'tip'));
      case 'payout-setup': {
        const { data: app } = await admin.from('caddie_applications').select('status').eq('user_id', user.id).maybeSingle();
        if (app?.status !== 'approved') throw new Oops('only approved caddies can set up payouts', 403);
        const p = await profileOf(user.id);
        let account = p.stripe_account_id as string | null;
        if (!account) {
          const a = await stripe.accounts.create({
            type: 'express',
            country: 'US',
            email: user.email,
            capabilities: { transfers: { requested: true } },
            business_type: 'individual',
            metadata: { loopr_user: user.id },
          });
          account = a.id;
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
        const ready = !!a.details_submitted && a.capabilities?.transfers === 'active';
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
