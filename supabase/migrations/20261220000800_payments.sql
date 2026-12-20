-- Payments with Stripe (test mode first).
-- Golfers save a card (Stripe Checkout, setup mode). Booking needs a card on file.
-- When the round is complete the card is charged the rate; the tip is a second charge.
-- With Stripe Connect the caddie's account gets 75% of the rate and 100% of the tip; Loopr keeps 25%.
-- Only the server (the "payments" Edge Function, using the secret key) writes card and Stripe fields.

alter table profiles add column if not exists stripe_customer_id text;
alter table profiles add column if not exists card_brand text;
alter table profiles add column if not exists card_last4 text;
alter table profiles add column if not exists payouts_ready boolean not null default false;

alter table payments add column if not exists kind text not null default 'round' check (kind in ('round', 'tip'));
alter table payments add column if not exists error text;
create unique index if not exists payments_booking_kind on payments (booking_id, kind);

-- Users can't fake a card or payout account by editing their own profile.
create or replace function guard_profile_fields() returns trigger language plpgsql as $$
begin
  if auth.uid() is not null and not is_owner() and (
       new.role is distinct from old.role
    or new.stripe_account_id is distinct from old.stripe_account_id
    or new.stripe_customer_id is distinct from old.stripe_customer_id
    or new.card_brand is distinct from old.card_brand
    or new.card_last4 is distinct from old.card_last4
    or new.payouts_ready is distinct from old.payouts_ready) then
    raise exception 'only Loopr can change role, card or payout fields';
  end if;
  return new;
end $$;

-- Booking needs a saved card.
create or replace function require_card() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from profiles where id = new.golfer_id and card_last4 is not null) then
    raise exception 'add a card in Account before booking';
  end if;
  return new;
end $$;
drop trigger if exists bookings_require_card on bookings;
create trigger bookings_require_card before insert on bookings for each row execute function require_card();

-- Golfer and caddie see the payments on their bookings.
drop policy if exists "own payments" on payments;
create policy "own payments" on payments for select using (
  booking_id in (select id from bookings where golfer_id = auth.uid() or caddie_id = auth.uid()) or is_owner());

grant execute on all functions in schema public to authenticated;
