// Payments: all Stripe work happens in the "payments" Edge Function (supabase/functions/payments).
// The app never sees a card number or a Stripe secret key; Stripe's own pages collect card and bank details.
// In demo mode everything is simulated.
import { Linking, Platform } from 'react-native';
import { supabase } from './supabase';
import { demoProfileNow, saveDemoCard } from './api';

let demoPayoutsReady = false;

async function call<T>(action: string, extra: Record<string, unknown> = {}): Promise<T> {
  if (!supabase) throw new Error('demo');
  const { data, error } = await supabase.functions.invoke('payments', { body: { action, ...extra } });
  if (error) {
    // The function sends { error: "..." } with a non-2xx status; show that message.
    let msg = error.message;
    try { const body = await (error as { context?: Response }).context?.json(); if (body?.error) msg = body.error; } catch { /* keep msg */ }
    if (/Failed to send|not found|404/i.test(msg)) msg = 'Payments aren’t set up on the server yet.';
    throw new Error(msg);
  }
  return data as T;
}

const origin = () => (Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.origin : 'https://loopr.app');

function go(url: string) {
  if (Platform.OS === 'web' && typeof window !== 'undefined') window.location.assign(url);
  else Linking.openURL(url);
}

/** Opens Stripe's secure page to save a card. Returns when the page is opening. */
export async function addCard(returnPath = '/account'): Promise<void> {
  if (!supabase) { saveDemoCard('visa', '4242'); return; }
  const { url } = await call<{ url: string }>('card-setup', { origin: origin(), return_path: returnPath });
  go(url);
}

/** After Stripe sends the golfer back: read the saved card. */
export async function refreshCard(): Promise<{ brand: string | null; last4: string | null }> {
  if (!supabase) { const p = demoProfileNow(); return { brand: p.card_brand, last4: p.card_last4 }; }
  return call('card-status');
}

/** Charge the round's price once it's complete. Safe to call twice. */
export async function chargeRound(bookingId: number): Promise<string> {
  if (!supabase) return 'charged';
  return (await call<{ status: string }>('charge', { booking_id: bookingId })).status;
}

/** Charge the tip (100% to the caddie). */
export async function chargeTip(bookingId: number): Promise<string> {
  if (!supabase) return 'charged';
  return (await call<{ status: string }>('tip', { booking_id: bookingId })).status;
}

/** Opens Stripe's page where a caddie adds their bank account for payouts. */
export async function setupPayouts(): Promise<void> {
  if (!supabase) { demoPayoutsReady = true; return; }
  const { url } = await call<{ url: string }>('payout-setup', { origin: origin() });
  go(url);
}

export async function payoutStatus(): Promise<{ ready: boolean; started: boolean }> {
  if (!supabase) return { ready: demoPayoutsReady, started: demoPayoutsReady };
  return call('payout-status');
}

export const cardText = (brand: string | null | undefined, last4: string | null | undefined) =>
  last4 ? `${brand ? brand[0].toUpperCase() + brand.slice(1) : 'Card'} •••• ${last4}` : null;
