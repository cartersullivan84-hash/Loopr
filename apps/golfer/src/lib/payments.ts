// Payments: all Stripe work happens in the "payments" Edge Function (supabase/functions/payments).
// The golfer pays once a caddie accepts, on Stripe's own page (card, Apple Pay, Google Pay or Cash App Pay).
// The app never sees card numbers or Stripe keys. In demo mode everything is simulated.
import { Linking, Platform } from 'react-native';
import { supabase } from './supabase';
import { demoBookings, cancelBooking } from './api';

export type PayMethod = 'wallet' | 'card' | 'cashapp';

let demoPayoutsReady = false;

async function call<T>(action: string, extra: Record<string, unknown> = {}): Promise<T> {
  if (!supabase) throw new Error('demo');
  const { data, error } = await supabase.functions.invoke('payments', { body: { action, origin: origin(), ...extra } });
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

/** Pay for an accepted round. Opens Stripe's page (Apple Pay and Google Pay show up there on devices that have them). */
export async function payForRound(bookingId: number, method: PayMethod): Promise<void> {
  if (!supabase) {
    const b = demoBookings.find((x) => x.id === bookingId);
    if (b) b.paid_at = new Date().toISOString();
    return;
  }
  const res = await call<{ url?: string; paid?: boolean }>('pay', { booking_id: bookingId, method: method === 'cashapp' ? 'cashapp' : 'card' });
  if (res.url) go(res.url);
}

/** Back from Stripe: check the payment went through. */
export async function confirmPaid(bookingId: number): Promise<boolean> {
  if (!supabase) return !!demoBookings.find((x) => x.id === bookingId)?.paid_at;
  return (await call<{ paid: boolean }>('pay-status', { booking_id: bookingId })).paid;
}

/** Charge the tip (100% to the caddie). Uses the card or wallet they paid with, or opens Stripe's page. */
export async function payTip(bookingId: number): Promise<void> {
  if (!supabase) return;
  const res = await call<{ url?: string; status?: string }>('tip', { booking_id: bookingId });
  if (res.url) go(res.url);
}

export async function confirmTip(bookingId: number): Promise<boolean> {
  if (!supabase) return true;
  return (await call<{ paid: boolean }>('tip-status', { booking_id: bookingId })).paid;
}

/** Cancel a round. A paid round is refunded in full. */
export async function cancelRound(bookingId: number, paid: boolean): Promise<void> {
  if (!supabase || !paid) return cancelBooking(bookingId);
  await call('cancel', { booking_id: bookingId });
}

/** Opens Stripe's page where a caddie adds their bank account for payouts. */
export async function setupPayouts(): Promise<void> {
  if (!supabase) { demoPayoutsReady = true; return; }
  const { url } = await call<{ url: string }>('payout-setup');
  go(url);
}

export async function payoutStatus(): Promise<{ ready: boolean; started: boolean }> {
  if (!supabase) return { ready: demoPayoutsReady, started: demoPayoutsReady };
  return call('payout-status');
}
