-- Golfer app support: auto-create profiles, lock down roles, tip/cancel/rate functions.

-- Every new login gets a golfer profile.
create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, full_name, phone)
  values (new.id, new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'phone')
  on conflict (id) do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function handle_new_user();

-- People can edit their own name/phone/photo, but only owners can change a role or payout account.
drop policy "own profile" on profiles;
create policy "read own profile" on profiles for select using (id = auth.uid() or is_owner());
create policy "edit own profile" on profiles for update using (id = auth.uid() or is_owner());
create policy "golfer sees their caddie" on profiles for select using (
  id in (select caddie_id from bookings where golfer_id = auth.uid()));

create or replace function guard_profile_fields() returns trigger language plpgsql as $$
begin
  if (new.role is distinct from old.role or new.stripe_account_id is distinct from old.stripe_account_id)
     and auth.uid() is not null and not is_owner() then
    raise exception 'only owners can change role or payout account';
  end if;
  return new;
end $$;
create trigger profiles_guard before update on profiles
  for each row execute function guard_profile_fields();

-- Golfer cancels a loop that hasn't started.
create or replace function cancel_booking(p_booking bigint)
returns bookings language plpgsql security definer set search_path = public as $$
declare b bookings;
begin
  update bookings set status = 'cancelled'
  where id = p_booking and golfer_id = auth.uid() and status in ('open', 'claimed')
  returning * into b;
  if not found then raise exception 'this round can no longer be cancelled'; end if;
  return b;
end $$;

-- Golfer adds a tip (100% to the caddie) and a rating after the round.
create or replace function finish_round(p_booking bigint, p_tip numeric, p_stars int, p_comment text default null)
returns bookings language plpgsql security definer set search_path = public as $$
declare b bookings;
begin
  if p_tip < 0 then raise exception 'tip cannot be negative'; end if;
  update bookings set tip = p_tip
  where id = p_booking and golfer_id = auth.uid() and status = 'completed'
  returning * into b;
  if not found then raise exception 'you can tip once the round is complete'; end if;
  insert into ratings (booking_id, stars, comment) values (p_booking, p_stars, p_comment)
  on conflict (booking_id) do update set stars = excluded.stars, comment = excluded.comment;
  return b;
end $$;

-- Caddie's phone gets new loops instantly.
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table bookings;
  end if;
end $$;
