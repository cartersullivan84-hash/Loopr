-- Pay when the caddie accepts (Carter, 2026-12-20), replacing "card on file, charge after the round".
-- 1. Golfer books with no payment details.
-- 2. A caddie accepts. The golfer must pay (card, Apple Pay, Google Pay, Cash App Pay on Stripe's page)
--    before they see the caddie's card, name and contact. The caddie can't start the loop until it's paid.
-- 3. Tip after the round is a second payment. Cancelling a paid round refunds it (done by the payments function).

drop trigger if exists bookings_require_card on bookings;
drop function if exists require_card();

alter table bookings add column if not exists paid_at timestamptz;
alter table payments add column if not exists checkout_session text;

-- Caddie card only after payment.
drop function if exists caddie_card(bigint);
create or replace function caddie_card(p_booking bigint)
returns table (caddie_id uuid, full_name text, photo_url text, bio text, rating numeric, loops int, caddie_since date)
language sql stable security definer set search_path = public as $$
  select p.id, p.full_name, p.photo_url, p.bio,
    (select round(avg(r.stars)::numeric, 2) from ratings r join bookings x on x.id = r.booking_id where x.caddie_id = p.id),
    (select count(*)::int from bookings x where x.caddie_id = p.id and x.status = 'completed'),
    p.created_at::date
  from bookings b join profiles p on p.id = b.caddie_id
  where b.id = p_booking and (b.golfer_id = auth.uid() or is_owner()) and (b.paid_at is not null or is_owner());
$$;

-- Call / text only after payment.
create or replace function round_contact(p_booking bigint)
returns table (full_name text, phone text, photo_url text, role text)
language sql stable security definer set search_path = public as $$
  select p.full_name, p.phone, p.photo_url, case when b.golfer_id = auth.uid() then 'caddie' else 'golfer' end
  from bookings b
  join profiles p on p.id = case when b.golfer_id = auth.uid() then b.caddie_id else b.golfer_id end
  where b.id = p_booking and auth.uid() in (b.golfer_id, b.caddie_id)
    and b.paid_at is not null
    and b.status in ('claimed', 'checked_in', 'on_course');
$$;

-- The golfer's profile view of the caddie also waits for payment.
drop policy if exists "golfer sees their caddie" on profiles;
create policy "golfer sees their caddie" on profiles for select using (
  id in (select caddie_id from bookings where golfer_id = auth.uid() and paid_at is not null));

-- Caddie can't start an unpaid loop.
create or replace function advance_loop(p_booking bigint)
returns bookings language plpgsql security definer set search_path = public as $$
declare b bookings;
begin
  select * into b from bookings where id = p_booking and caddie_id = auth.uid();
  if found and b.paid_at is null and b.status = 'claimed' then
    raise exception 'waiting for the golfer to pay';
  end if;
  update bookings set status = case status
      when 'claimed' then 'checked_in'::booking_status
      when 'checked_in' then 'on_course'::booking_status
      when 'on_course' then 'completed'::booking_status end
  where id = p_booking and caddie_id = auth.uid() and status in ('claimed', 'checked_in', 'on_course')
  returning * into b;
  if not found then raise exception 'nothing to update on this loop'; end if;
  return b;
end $$;

-- Caddie gives back an accepted loop the golfer hasn't paid for; it opens to every caddie again.
create or replace function release_loop(p_booking bigint)
returns bookings language plpgsql security definer set search_path = public as $$
declare b bookings;
begin
  update bookings set status = 'open', caddie_id = null, claimed_at = null, requested_caddie = null,
    rate = rate - demand_add, owner_cut = round((rate - demand_add) * 0.25, 2),
    caddie_share = (rate - demand_add) - round((rate - demand_add) * 0.25, 2), demand_add = 0
  where id = p_booking and caddie_id = auth.uid() and status = 'claimed' and paid_at is null
  returning * into b;
  if not found then raise exception 'only an unpaid loop can be released'; end if;
  insert into loop_declines (booking_id, caddie_id) values (p_booking, auth.uid()) on conflict do nothing;
  return b;
end $$;

-- A paid round is cancelled through the payments function so it can be refunded.
create or replace function cancel_booking(p_booking bigint)
returns bookings language plpgsql security definer set search_path = public as $$
declare b bookings;
begin
  update bookings set status = 'cancelled'
  where id = p_booking and golfer_id = auth.uid() and status in ('open', 'claimed') and paid_at is null
  returning * into b;
  if not found then raise exception 'this round can no longer be cancelled here'; end if;
  return b;
end $$;

grant execute on all functions in schema public to authenticated;
