-- Loopr database: RESET + SETUP. Safe to run more than once.
-- The first part removes any Loopr tables, types and functions from an earlier attempt
-- (only Loopr's own objects; nothing else in your project is touched), then builds everything fresh.
-- Paste this whole file into Supabase > SQL Editor > New query, then click Run.

drop trigger if exists on_auth_user_created on auth.users;
drop table if exists loop_declines cascade;
drop table if exists ratings, payments, bookings, caddie_courses, test_attempts, caddie_applications, holidays, courses, profiles cascade;
drop function if exists handle_new_user() cascade;
drop function if exists guard_profile_fields() cascade;
drop function if exists is_owner() cascade;
drop function if exists caddie_price(numeric, int, bag_type, boolean, boolean) cascade;
drop function if exists loop_price(numeric, int, service_type, bag_type, int, boolean, boolean) cascade;
drop function if exists tee_time_price(numeric, int) cascade;
drop function if exists create_booking(int, timestamptz, int, bag_type, boolean) cascade;
drop function if exists create_booking(int, timestamptz, int, bag_type, boolean, service_type, int) cascade;
drop function if exists claim_loop(bigint) cascade;
drop function if exists cancel_booking(bigint) cascade;
drop function if exists finish_round(bigint, numeric, int, text) cascade;
drop function if exists caddie_card(bigint) cascade;
drop function if exists caddies_per_course() cascade;
drop function if exists advance_loop(bigint) cascade;
drop function if exists start_application(text, jsonb, int[]) cascade;
drop function if exists submit_test(text, int[]) cascade;
drop function if exists review_caddie(uuid, boolean) cascade;
drop function if exists caddie_applicants() cascade;
drop function if exists round_contact(bigint) cascade;
drop function if exists my_caddie_stats() cascade;
drop function if exists demand_add(numeric, int) cascade;
drop function if exists set_available(boolean) cascade;
drop function if exists require_card() cascade;
drop function if exists release_loop(bigint) cascade;
drop function if exists decline_loop(bigint) cascade;
drop function if exists available_caddies(int, timestamptz) cascade;
drop function if exists create_booking(int, timestamptz, int, bag_type, boolean, service_type, int, uuid) cascade;
drop type if exists service_type, payment_status, bag_type, booking_status, application_status, user_role cascade;

-- ===== migrations/20261219000000_init.sql =====
-- Loopr initial schema: profiles, courses, caddie applications, bookings, payments.
-- Runs on Supabase (Postgres 15+). auth.users is provided by Supabase Auth.

create type user_role as enum ('golfer', 'caddie', 'owner');
create type application_status as enum ('applying', 'test_rules', 'test_skills', 'in_review', 'approved', 'rejected');
create type booking_status as enum ('open', 'claimed', 'on_course', 'completed', 'cancelled');
create type bag_type as enum ('single', 'double');
create type payment_status as enum ('held', 'charged', 'refunded', 'paid_out', 'failed');

create table profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role user_role not null default 'golfer',
  full_name text,
  phone text,
  photo_url text,
  stripe_account_id text,           -- caddies only (Stripe Connect Express)
  created_at timestamptz not null default now()
);

create table courses (
  id serial primary key,
  name text not null unique,
  town text,
  green_fee_18 numeric(8,2) not null check (green_fee_18 > 0),
  fee_source text,
  fee_checked_on date,
  active boolean not null default true
);

create table holidays (
  day date primary key,
  name text not null
);

create table caddie_applications (
  user_id uuid primary key references profiles (id) on delete cascade,
  status application_status not null default 'applying',
  experience text,
  availability jsonb not null default '{}',
  background_check text not null default 'not_started',
  reviewed_by uuid references profiles (id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create table test_attempts (
  id bigserial primary key,
  user_id uuid not null references caddie_applications (user_id) on delete cascade,
  test text not null check (test in ('rules', 'skills')),
  score int not null,
  out_of int not null,
  passed boolean not null,
  taken_at timestamptz not null default now()
);

create table caddie_courses (
  caddie_id uuid references profiles (id) on delete cascade,
  course_id int references courses (id) on delete cascade,
  primary key (caddie_id, course_id)
);

-- Pricing rules (Carter, 2026-12-19):
--   18 holes: max($48, half the green fee). 9 holes: max($30, half the 18-hole rate).
--   Double bag: 1.67x, rounded to 50 cents. +$15 weekend/holiday. +$25 outing.
--   Owners take 25% of the rate, caddie keeps 75%. Tips are 100% the caddie's.
create or replace function caddie_price(
  p_green_fee numeric, p_holes int, p_bag bag_type, p_weekend_or_holiday boolean, p_outing boolean,
  out base numeric, out weekend_add numeric, out outing_add numeric,
  out rate numeric, out owner_cut numeric, out caddie_share numeric)
language plpgsql immutable as $$
begin
  if p_holes not in (9, 18) then raise exception 'holes must be 9 or 18'; end if;
  base := greatest(48, round(p_green_fee / 2, 2));
  if p_holes = 9 then base := greatest(30, round(base / 2, 2)); end if;
  if p_bag = 'double' then base := round(round(base * 1.67 * 2) / 2, 2); end if;
  weekend_add := case when p_weekend_or_holiday then 15 else 0 end;
  outing_add := case when p_outing then 25 else 0 end;
  rate := base + weekend_add + outing_add;
  owner_cut := round(rate * 0.25, 2);
  caddie_share := rate - owner_cut;
end $$;

create table bookings (
  id bigserial primary key,
  golfer_id uuid not null references profiles (id),
  course_id int not null references courses (id),
  tee_time timestamptz not null,
  holes int not null check (holes in (9, 18)),
  bag bag_type not null default 'single',
  outing boolean not null default false,
  status booking_status not null default 'open',
  caddie_id uuid references profiles (id),
  claimed_at timestamptz,
  -- price is locked at booking time so later fee changes don't move it
  base numeric(8,2) not null,
  weekend_add numeric(8,2) not null,
  outing_add numeric(8,2) not null,
  rate numeric(8,2) not null,
  owner_cut numeric(8,2) not null,
  caddie_share numeric(8,2) not null,
  tip numeric(8,2) not null default 0 check (tip >= 0),
  created_at timestamptz not null default now()
);
create index on bookings (course_id, status, tee_time);

-- Golfers create bookings through this function so the price always comes from the server.
create or replace function create_booking(p_course int, p_tee_time timestamptz, p_holes int, p_bag bag_type, p_outing boolean)
returns bookings language plpgsql security definer set search_path = public as $$
declare c courses; p record; local_day date; b bookings;
begin
  select * into c from courses where id = p_course and active;
  if not found then raise exception 'course not available'; end if;
  local_day := (p_tee_time at time zone 'America/Chicago')::date;
  select * into p from caddie_price(c.green_fee_18, p_holes, p_bag,
    extract(isodow from local_day) >= 6 or exists (select 1 from holidays where day = local_day), p_outing);
  insert into bookings (golfer_id, course_id, tee_time, holes, bag, outing, base, weekend_add, outing_add, rate, owner_cut, caddie_share)
  values (auth.uid(), p_course, p_tee_time, p_holes, p_bag, p_outing, p.base, p.weekend_add, p.outing_add, p.rate, p.owner_cut, p.caddie_share)
  returning * into b;
  return b;
end $$;

-- First approved caddie at that course to claim an open loop gets it.
create or replace function claim_loop(p_booking bigint)
returns bookings language plpgsql security definer set search_path = public as $$
declare b bookings;
begin
  if not exists (select 1 from caddie_applications where user_id = auth.uid() and status = 'approved') then
    raise exception 'only approved caddies can claim loops';
  end if;
  update bookings set status = 'claimed', caddie_id = auth.uid(), claimed_at = now()
  where id = p_booking and status = 'open'
    and course_id in (select course_id from caddie_courses where caddie_id = auth.uid())
  returning * into b;
  if not found then raise exception 'loop is no longer open'; end if;
  return b;
end $$;

create table payments (
  id bigserial primary key,
  booking_id bigint not null references bookings (id),
  stripe_payment_intent text unique,
  stripe_transfer text,
  amount numeric(8,2) not null,
  status payment_status not null default 'held',
  created_at timestamptz not null default now()
);

create table ratings (
  booking_id bigint primary key references bookings (id),
  stars int not null check (stars between 1 and 5),
  comment text,
  created_at timestamptz not null default now()
);

-- Row-level security: each person sees only their own rows; owners see everything.
create or replace function is_owner() returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from profiles where id = auth.uid() and role = 'owner') $$;

alter table profiles enable row level security;
alter table courses enable row level security;
alter table holidays enable row level security;
alter table caddie_applications enable row level security;
alter table test_attempts enable row level security;
alter table caddie_courses enable row level security;
alter table bookings enable row level security;
alter table payments enable row level security;
alter table ratings enable row level security;

create policy "own profile" on profiles for all using (id = auth.uid() or is_owner()) with check (id = auth.uid() or is_owner());
create policy "courses readable" on courses for select using (true);
create policy "owners edit courses" on courses for all using (is_owner()) with check (is_owner());
create policy "holidays readable" on holidays for select using (true);
create policy "owners edit holidays" on holidays for all using (is_owner()) with check (is_owner());
create policy "own application" on caddie_applications for select using (user_id = auth.uid() or is_owner());
create policy "start application" on caddie_applications for insert with check (user_id = auth.uid() and status = 'applying');
create policy "owners review" on caddie_applications for update using (is_owner());
create policy "own tests" on test_attempts for select using (user_id = auth.uid() or is_owner());
create policy "own courses" on caddie_courses for select using (caddie_id = auth.uid() or is_owner());
create policy "see bookings" on bookings for select using (
  golfer_id = auth.uid() or caddie_id = auth.uid() or is_owner()
  or (status = 'open' and course_id in (select course_id from caddie_courses where caddie_id = auth.uid())));
create policy "own payments" on payments for select using (
  is_owner() or booking_id in (select id from bookings where golfer_id = auth.uid() or caddie_id = auth.uid()));
create policy "see ratings" on ratings for select using (
  is_owner() or booking_id in (select id from bookings where golfer_id = auth.uid() or caddie_id = auth.uid()));
create policy "golfer rates" on ratings for insert with check (
  booking_id in (select id from bookings where golfer_id = auth.uid() and status = 'completed'));

-- ===== migrations/20261219000100_golfer_app.sql =====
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

-- ===== migrations/20261219000200_live_round.sql =====
-- Uber-style live round: caddie check-in status, public caddie card, map coordinates.

alter type booking_status add value if not exists 'checked_in' after 'claimed';

alter table courses add column if not exists lat double precision;
alter table courses add column if not exists lng double precision;

-- What a golfer sees about their caddie: name, photo, average rating, loops done.
create or replace function caddie_card(p_booking bigint)
returns table (caddie_id uuid, full_name text, photo_url text, rating numeric, loops int, caddie_since date)
language sql stable security definer set search_path = public as $$
  select p.id, p.full_name, p.photo_url,
    (select round(avg(r.stars)::numeric, 2) from ratings r join bookings x on x.id = r.booking_id where x.caddie_id = p.id),
    (select count(*)::int from bookings x where x.caddie_id = p.id and x.status = 'completed'),
    p.created_at::date
  from bookings b join profiles p on p.id = b.caddie_id
  where b.id = p_booking and (b.golfer_id = auth.uid() or is_owner());
$$;

-- How many approved caddies work each course (shown as "caddies nearby").
create or replace function caddies_per_course()
returns table (course_id int, caddies int)
language sql stable security definer set search_path = public as $$
  select cc.course_id, count(*)::int
  from caddie_courses cc join caddie_applications a on a.user_id = cc.caddie_id and a.status = 'approved'
  group by cc.course_id;
$$;

-- Caddie moves their loop along: claimed -> checked_in -> on_course -> completed.
create or replace function advance_loop(p_booking bigint)
returns bookings language plpgsql security definer set search_path = public as $$
declare b bookings;
begin
  update bookings set status = case status
      when 'claimed' then 'checked_in'::booking_status
      when 'checked_in' then 'on_course'::booking_status
      when 'on_course' then 'completed'::booking_status end
  where id = p_booking and caddie_id = auth.uid() and status in ('claimed', 'checked_in', 'on_course')
  returning * into b;
  if not found then raise exception 'nothing to update on this loop'; end if;
  return b;
end $$;

-- ===== migrations/20261219000300_forecaddie.sql =====
-- Forecaddies: one forecaddie walks ahead of a group of 2-4 golfers and carries no bags.
-- Pricing (2026-12-19): 18 holes = max($25, 25% of green fee) per golfer; 9 holes = max($15, half that) per golfer.
-- Weekend/holiday +$15 and outing +$25 are per group. Same 25/75 split; tips 100% to the forecaddie.

create type service_type as enum ('caddie', 'forecaddie');

alter table bookings add column service service_type not null default 'caddie';
alter table bookings add column golfers int not null default 1 check (golfers between 1 and 4);
alter table bookings add constraint forecaddie_group check (service = 'caddie' or golfers between 2 and 4);

create or replace function loop_price(
  p_green_fee numeric, p_holes int, p_service service_type, p_bag bag_type, p_golfers int,
  p_weekend_or_holiday boolean, p_outing boolean,
  out base numeric, out weekend_add numeric, out outing_add numeric,
  out rate numeric, out owner_cut numeric, out caddie_share numeric)
language plpgsql immutable as $$
declare per numeric;
begin
  if p_service = 'caddie' then
    select c.base, c.weekend_add, c.outing_add, c.rate, c.owner_cut, c.caddie_share
      into base, weekend_add, outing_add, rate, owner_cut, caddie_share
      from caddie_price(p_green_fee, p_holes, p_bag, p_weekend_or_holiday, p_outing) c;
    return;
  end if;
  if p_holes not in (9, 18) then raise exception 'holes must be 9 or 18'; end if;
  if p_golfers not between 2 and 4 then raise exception 'a forecaddie group is 2 to 4 golfers'; end if;
  per := greatest(25, round(p_green_fee * 0.25, 2));
  if p_holes = 9 then per := greatest(15, round(per / 2, 2)); end if;
  base := per * p_golfers;
  weekend_add := case when p_weekend_or_holiday then 15 else 0 end;
  outing_add := case when p_outing then 25 else 0 end;
  rate := base + weekend_add + outing_add;
  owner_cut := round(rate * 0.25, 2);
  caddie_share := rate - owner_cut;
end $$;

drop function create_booking(int, timestamptz, int, bag_type, boolean);
create or replace function create_booking(
  p_course int, p_tee_time timestamptz, p_holes int, p_bag bag_type, p_outing boolean,
  p_service service_type default 'caddie', p_golfers int default 1)
returns bookings language plpgsql security definer set search_path = public as $$
declare c courses; p record; local_day date; b bookings; g int;
begin
  select * into c from courses where id = p_course and active;
  if not found then raise exception 'course not available'; end if;
  g := case when p_service = 'caddie' then (case when p_bag = 'double' then 2 else 1 end) else p_golfers end;
  local_day := (p_tee_time at time zone 'America/Chicago')::date;
  select * into p from loop_price(c.green_fee_18, p_holes, p_service, p_bag, g,
    extract(isodow from local_day) >= 6 or exists (select 1 from holidays where day = local_day), p_outing);
  insert into bookings (golfer_id, course_id, tee_time, holes, bag, outing, service, golfers,
                        base, weekend_add, outing_add, rate, owner_cut, caddie_share)
  values (auth.uid(), p_course, p_tee_time, p_holes, p_bag, p_outing, p_service, g,
          p.base, p.weekend_add, p.outing_add, p.rate, p.owner_cut, p.caddie_share)
  returning * into b;
  return b;
end $$;

-- ===== migrations/20261219000400_solo_forecaddie.sql =====
-- Solo forecaddie (Carter asked 2026-12-19): 1 golfer can book a forecaddie.
-- Price: 80% of that course's single-bag caddie rate, so it is always a bit cheaper than a caddie.
-- Groups of 2-4 keep the per-golfer price.

alter table bookings drop constraint forecaddie_group;
alter table bookings add constraint forecaddie_group check (golfers between 1 and 4);

create or replace function loop_price(
  p_green_fee numeric, p_holes int, p_service service_type, p_bag bag_type, p_golfers int,
  p_weekend_or_holiday boolean, p_outing boolean,
  out base numeric, out weekend_add numeric, out outing_add numeric,
  out rate numeric, out owner_cut numeric, out caddie_share numeric)
language plpgsql immutable as $$
declare per numeric;
begin
  if p_service = 'caddie' then
    select c.base, c.weekend_add, c.outing_add, c.rate, c.owner_cut, c.caddie_share
      into base, weekend_add, outing_add, rate, owner_cut, caddie_share
      from caddie_price(p_green_fee, p_holes, p_bag, p_weekend_or_holiday, p_outing) c;
    return;
  end if;
  if p_holes not in (9, 18) then raise exception 'holes must be 9 or 18'; end if;
  if p_golfers not between 1 and 4 then raise exception 'a forecaddie group is 1 to 4 golfers'; end if;
  if p_golfers = 1 then
    base := round((caddie_price(p_green_fee, p_holes, 'single', false, false)).base * 0.8, 2);
  else
    per := greatest(25, round(p_green_fee * 0.25, 2));
    if p_holes = 9 then per := greatest(15, round(per / 2, 2)); end if;
    base := per * p_golfers;
  end if;
  weekend_add := case when p_weekend_or_holiday then 15 else 0 end;
  outing_add := case when p_outing then 25 else 0 end;
  rate := base + weekend_add + outing_add;
  owner_cut := round(rate * 0.25, 2);
  caddie_share := rate - owner_cut;
end $$;

-- ===== migrations/20261220000000_tee_time_pricing.sql =====
-- New pricing (Carter, 2026-12-20): a percent of the tee time (the course's green fee per golfer). No minimums.
--   Single bag: 73% of the tee time.   Double bag: 110% of the tee time.
--   Forecaddie: 40% of the tee time for 1 golfer, plus 12% of the tee time for each extra golfer (2 = 52%, 3 = 64%, 4 = 76%).
--   9 holes uses half the 18-hole green fee as the tee time (guess until 9-hole fees are loaded).
--   Weekend/holiday +$15 and tournament/outing +$25 stay. Owners 25%, caddie 75%, tips 100% to caddie.

create or replace function tee_time_price(p_green_fee_18 numeric, p_holes int) returns numeric
language sql immutable as $$ select case when p_holes = 9 then round(p_green_fee_18 / 2, 2) else p_green_fee_18 end $$;

create or replace function caddie_price(
  p_green_fee numeric, p_holes int, p_bag bag_type, p_weekend_or_holiday boolean, p_outing boolean,
  out base numeric, out weekend_add numeric, out outing_add numeric,
  out rate numeric, out owner_cut numeric, out caddie_share numeric)
language plpgsql immutable as $$
begin
  if p_holes not in (9, 18) then raise exception 'holes must be 9 or 18'; end if;
  base := round(tee_time_price(p_green_fee, p_holes) * case when p_bag = 'double' then 1.10 else 0.73 end, 2);
  weekend_add := case when p_weekend_or_holiday then 15 else 0 end;
  outing_add := case when p_outing then 25 else 0 end;
  rate := base + weekend_add + outing_add;
  owner_cut := round(rate * 0.25, 2);
  caddie_share := rate - owner_cut;
end $$;

create or replace function loop_price(
  p_green_fee numeric, p_holes int, p_service service_type, p_bag bag_type, p_golfers int,
  p_weekend_or_holiday boolean, p_outing boolean,
  out base numeric, out weekend_add numeric, out outing_add numeric,
  out rate numeric, out owner_cut numeric, out caddie_share numeric)
language plpgsql immutable as $$
begin
  if p_service = 'caddie' then
    select c.base, c.weekend_add, c.outing_add, c.rate, c.owner_cut, c.caddie_share
      into base, weekend_add, outing_add, rate, owner_cut, caddie_share
      from caddie_price(p_green_fee, p_holes, p_bag, p_weekend_or_holiday, p_outing) c;
    return;
  end if;
  if p_holes not in (9, 18) then raise exception 'holes must be 9 or 18'; end if;
  if p_golfers not between 1 and 4 then raise exception 'a forecaddie group is 1 to 4 golfers'; end if;
  base := round(tee_time_price(p_green_fee, p_holes) * (0.40 + 0.12 * (p_golfers - 1)), 2);
  weekend_add := case when p_weekend_or_holiday then 15 else 0 end;
  outing_add := case when p_outing then 25 else 0 end;
  rate := base + weekend_add + outing_add;
  owner_cut := round(rate * 0.25, 2);
  caddie_share := rate - owner_cut;
end $$;

-- ===== seed.sql =====
-- Courses and green fees from the prototype (weekday 18 holes; some estimated, re-check before launch).
insert into courses (name, town, green_fee_18, fee_source) values
  ('Willowcrest', 'Oak Brook', 95, 'estimate'),
  ('Mistwood', 'Romeoville', 65, 'course site'),
  ('Bolingbrook', 'Bolingbrook', 90, 'course site, 2024'),
  ('Seven Bridges', 'Woodridge', 129, 'estimate'),
  ('Highlands of Elgin', 'Elgin', 44, 'resident rate'),
  ('Belmont', 'Downers Grove', 31, 'course site'),
  ('Oak Brook', 'Oak Brook', 57, 'course site'),
  ('Arrowhead', 'Wheaton', 68, 'course site');

-- Approximate map positions for the course map.
update courses set lat = v.lat, lng = v.lng from (values
  ('Willowcrest', 41.846, -87.951), ('Mistwood', 41.637, -88.107), ('Bolingbrook', 41.676, -88.096),
  ('Seven Bridges', 41.748, -88.058), ('Highlands of Elgin', 42.058, -88.330), ('Belmont', 41.801, -88.005),
  ('Oak Brook', 41.829, -87.962), ('Arrowhead', 41.844, -88.148)
) v(name, lat, lng) where courses.name = v.name;

-- ===== migrations/20261220000100_grants.sql =====
-- Let the app's logins reach the tables. Row-level security policies still decide which rows each person sees.
-- (New Supabase projects don't grant these automatically for tables made in the SQL editor.)
grant usage on schema public to anon, authenticated;
grant select on all tables in schema public to anon, authenticated;
grant insert, update on profiles, caddie_applications, ratings to authenticated;
grant usage on all sequences in schema public to authenticated;
grant execute on all functions in schema public to authenticated;

-- ===== migrations/20261220000200_caddie_side.sql =====
-- Caddie side inside the one Loopr app (Carter, 2026-12-20):
-- any golfer can apply under Account, pass Test 1 (rules) and Test 2 (skills), the owner approves,
-- then a Caddie tab lets them accept loops, run their rounds, see rating/earnings, and set photo + bio.
-- Golfer and caddie can call/text each other once a loop is accepted.

alter table profiles add column if not exists bio text;
alter table caddie_applications add column if not exists submitted_at timestamptz;

-- 1. Start (or update) an application: experience, availability, home courses. Moves to Test 1.
create or replace function start_application(p_experience text, p_availability jsonb, p_courses int[])
returns caddie_applications language plpgsql security definer set search_path = public as $$
declare a caddie_applications;
begin
  if auth.uid() is null then raise exception 'please log in first'; end if;
  if coalesce(array_length(p_courses, 1), 0) = 0 then raise exception 'pick at least one course'; end if;
  insert into caddie_applications (user_id, status, experience, availability)
  values (auth.uid(), 'test_rules', p_experience, coalesce(p_availability, '{}'))
  on conflict (user_id) do update
    set experience = excluded.experience, availability = excluded.availability,
        status = case when caddie_applications.status in ('applying', 'rejected') then 'test_rules'::application_status
                      else caddie_applications.status end
  returning * into a;
  delete from caddie_courses where caddie_id = auth.uid();
  insert into caddie_courses (caddie_id, course_id) select auth.uid(), unnest(p_courses);
  return a;
end $$;

-- 2. Grade a test on the server (the answer key never reaches the app). Pass = 5 of 6.
create or replace function submit_test(p_test text, p_answers int[])
returns table (score int, out_of int, passed boolean, status application_status)
language plpgsql security definer set search_path = public as $$
declare k int[]; s int := 0; a caddie_applications;
begin
  select * into a from caddie_applications where user_id = auth.uid();
  if not found then raise exception 'start your application first'; end if;
  if p_test = 'rules' then
    if a.status <> 'test_rules' then raise exception 'Test 1 is not open right now'; end if;
    k := array[2, 1, 1, 1, 1, 2];
  elsif p_test = 'skills' then
    if a.status <> 'test_skills' then raise exception 'Test 2 is not open right now'; end if;
    k := array[2, 1, 1, 1, 1, 1];
  else raise exception 'unknown test';
  end if;
  for i in 1 .. array_length(k, 1) loop
    if p_answers[i] = k[i] then s := s + 1; end if;
  end loop;
  score := s; out_of := array_length(k, 1); passed := s >= 5;
  insert into test_attempts (user_id, test, score, out_of, passed) values (auth.uid(), p_test, s, out_of, passed);
  if passed then
    update caddie_applications set
      status = case when p_test = 'rules' then 'test_skills'::application_status else 'in_review'::application_status end,
      submitted_at = case when p_test = 'skills' then now() else submitted_at end
    where user_id = auth.uid();
  end if;
  select c.status into status from caddie_applications c where c.user_id = auth.uid();
  return next;
end $$;

-- 3. Owner approves or rejects.
create or replace function review_caddie(p_user uuid, p_approve boolean)
returns caddie_applications language plpgsql security definer set search_path = public as $$
declare a caddie_applications;
begin
  if not is_owner() then raise exception 'only owners can review caddies'; end if;
  update caddie_applications
    set status = case when p_approve then 'approved'::application_status else 'rejected'::application_status end,
        reviewed_by = auth.uid(), reviewed_at = now()
  where user_id = p_user returning * into a;
  if not found then raise exception 'application not found'; end if;
  return a;
end $$;

-- Owner's review list, with names and test scores.
create or replace function caddie_applicants()
returns table (user_id uuid, full_name text, phone text, photo_url text, status application_status, experience text,
               courses text, rules_score int, skills_score int, submitted_at timestamptz)
language sql stable security definer set search_path = public as $$
  select a.user_id, p.full_name, p.phone, p.photo_url, a.status, a.experience,
    (select string_agg(c.name, ', ' order by c.name) from caddie_courses cc join courses c on c.id = cc.course_id where cc.caddie_id = a.user_id),
    (select max(t.score) from test_attempts t where t.user_id = a.user_id and t.test = 'rules'),
    (select max(t.score) from test_attempts t where t.user_id = a.user_id and t.test = 'skills'),
    a.submitted_at
  from caddie_applications a join profiles p on p.id = a.user_id
  where is_owner()
  order by (a.status = 'in_review') desc, a.submitted_at desc nulls last;
$$;

-- 4. A caddie can't accept their own booking.
create or replace function claim_loop(p_booking bigint)
returns bookings language plpgsql security definer set search_path = public as $$
declare b bookings;
begin
  if not exists (select 1 from caddie_applications where user_id = auth.uid() and status = 'approved') then
    raise exception 'only approved caddies can claim loops';
  end if;
  update bookings set status = 'claimed', caddie_id = auth.uid(), claimed_at = now()
  where id = p_booking and status = 'open' and golfer_id <> auth.uid()
    and course_id in (select course_id from caddie_courses where caddie_id = auth.uid())
  returning * into b;
  if not found then raise exception 'loop is no longer open'; end if;
  return b;
end $$;

-- Caddie sees the name/photo of golfers on their loops.
drop policy if exists "caddie sees their golfer" on profiles;
create policy "caddie sees their golfer" on profiles for select using (
  id in (select golfer_id from bookings where caddie_id = auth.uid()));

-- 5. Call / text: the other person's name and phone, only while the loop is active.
create or replace function round_contact(p_booking bigint)
returns table (full_name text, phone text, photo_url text, role text)
language sql stable security definer set search_path = public as $$
  select p.full_name, p.phone, p.photo_url, case when b.golfer_id = auth.uid() then 'caddie' else 'golfer' end
  from bookings b
  join profiles p on p.id = case when b.golfer_id = auth.uid() then b.caddie_id else b.golfer_id end
  where b.id = p_booking and auth.uid() in (b.golfer_id, b.caddie_id)
    and b.status in ('claimed', 'checked_in', 'on_course');
$$;

-- 6. Caddie dashboard numbers.
create or replace function my_caddie_stats()
returns table (rating numeric, ratings int, loops int, earned numeric, earned_week numeric, upcoming int)
language sql stable security definer set search_path = public as $$
  select
    (select round(avg(r.stars)::numeric, 2) from ratings r join bookings b on b.id = r.booking_id where b.caddie_id = auth.uid()),
    (select count(*)::int from ratings r join bookings b on b.id = r.booking_id where b.caddie_id = auth.uid()),
    (select count(*)::int from bookings where caddie_id = auth.uid() and status = 'completed'),
    (select coalesce(sum(caddie_share + tip), 0) from bookings where caddie_id = auth.uid() and status = 'completed'),
    (select coalesce(sum(caddie_share + tip), 0) from bookings where caddie_id = auth.uid() and status = 'completed'
       and tee_time >= date_trunc('week', now())),
    (select count(*)::int from bookings where caddie_id = auth.uid() and status in ('claimed', 'checked_in', 'on_course'));
$$;

-- caddie_card now includes the bio.
drop function if exists caddie_card(bigint);
create or replace function caddie_card(p_booking bigint)
returns table (caddie_id uuid, full_name text, photo_url text, bio text, rating numeric, loops int, caddie_since date)
language sql stable security definer set search_path = public as $$
  select p.id, p.full_name, p.photo_url, p.bio,
    (select round(avg(r.stars)::numeric, 2) from ratings r join bookings x on x.id = r.booking_id where x.caddie_id = p.id),
    (select count(*)::int from bookings x where x.caddie_id = p.id and x.status = 'completed'),
    p.created_at::date
  from bookings b join profiles p on p.id = b.caddie_id
  where b.id = p_booking and (b.golfer_id = auth.uid() or is_owner());
$$;

grant execute on all functions in schema public to authenticated;

-- ===== migrations/20261220000300_avatars_storage.sql =====
-- Profile photos (Supabase Storage). Each person can only upload into a folder named after their own id.
-- Photos are public so golfers can see their caddie's picture.
insert into storage.buckets (id, name, public) values ('avatars', 'avatars', true) on conflict (id) do nothing;

drop policy if exists "avatars: upload own" on storage.objects;
drop policy if exists "avatars: replace own" on storage.objects;
drop policy if exists "avatars: read own" on storage.objects;
create policy "avatars: upload own" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "avatars: replace own" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "avatars: read own" on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

-- ===== migrations/20261220000400_pick_caddie.sql =====
-- Pick your caddie (Carter, 2026-12-20): after choosing a tee time, the golfer sees the caddies
-- free at that course, highest rated first, and picks one. In-demand caddies cost a little more:
--   +$4 "Top rated": rating 4.95+ and 100+ loops
--   +$2 "Popular":   rating 4.80+ and 25+ loops
--   +$0 everyone else (and new caddies with no ratings yet)
-- The demand add-on is part of the rate, so it splits 75/25 like the rest. "Any available caddie" stays at the standard price.
-- Only the picked caddie can see and accept a requested loop.

alter table bookings add column if not exists requested_caddie uuid references profiles (id);
alter table bookings add column if not exists demand_add numeric(8,2) not null default 0;

create or replace function demand_add(p_rating numeric, p_loops int) returns numeric
language sql immutable as $$
  select case
    when coalesce(p_rating, 0) >= 4.95 and coalesce(p_loops, 0) >= 100 then 4
    when coalesce(p_rating, 0) >= 4.80 and coalesce(p_loops, 0) >= 25 then 2
    else 0 end::numeric;
$$;

-- Caddies approved for this course and free within 5 hours of the tee time, best rated first.
create or replace function available_caddies(p_course int, p_tee_time timestamptz)
returns table (caddie_id uuid, full_name text, photo_url text, bio text, rating numeric, loops int, demand_add numeric)
language sql stable security definer set search_path = public as $$
  with c as (
    select p.id, p.full_name, p.photo_url, p.bio,
      (select round(avg(r.stars)::numeric, 2) from ratings r join bookings x on x.id = r.booking_id where x.caddie_id = p.id) as rating,
      (select count(*)::int from bookings x where x.caddie_id = p.id and x.status = 'completed') as loops
    from caddie_courses cc
    join caddie_applications a on a.user_id = cc.caddie_id and a.status = 'approved'
    join profiles p on p.id = cc.caddie_id
    where cc.course_id = p_course
      and p.id is distinct from auth.uid()
      and not exists (
        select 1 from bookings x
        where ((x.caddie_id = p.id and x.status in ('claimed', 'checked_in', 'on_course'))
            or (x.requested_caddie = p.id and x.status = 'open'))
          and abs(extract(epoch from x.tee_time - p_tee_time)) < 5 * 3600)
  )
  select id, full_name, photo_url, bio, rating, loops, demand_add(rating, loops)
  from c order by rating desc nulls last, loops desc, full_name;
$$;

drop function if exists create_booking(int, timestamptz, int, bag_type, boolean, service_type, int);
create or replace function create_booking(
  p_course int, p_tee_time timestamptz, p_holes int, p_bag bag_type, p_outing boolean,
  p_service service_type default 'caddie', p_golfers int default 1, p_caddie uuid default null)
returns bookings language plpgsql security definer set search_path = public as $$
declare c courses; p record; local_day date; b bookings; g int; extra numeric := 0; r numeric;
begin
  select * into c from courses where id = p_course and active;
  if not found then raise exception 'course not available'; end if;
  if p_caddie is not null then
    select a.demand_add into extra from available_caddies(p_course, p_tee_time) a where a.caddie_id = p_caddie;
    if not found then raise exception 'that caddie is no longer available at this time'; end if;
  end if;
  g := case when p_service = 'caddie' then (case when p_bag = 'double' then 2 else 1 end) else p_golfers end;
  local_day := (p_tee_time at time zone 'America/Chicago')::date;
  select * into p from loop_price(c.green_fee_18, p_holes, p_service, p_bag, g,
    extract(isodow from local_day) >= 6 or exists (select 1 from holidays where day = local_day), p_outing);
  r := p.rate + extra;
  insert into bookings (golfer_id, course_id, tee_time, holes, bag, outing, service, golfers,
                        base, weekend_add, outing_add, demand_add, rate, owner_cut, caddie_share, requested_caddie)
  values (auth.uid(), p_course, p_tee_time, p_holes, p_bag, p_outing, p_service, g,
          p.base, p.weekend_add, p.outing_add, extra, r, round(r * 0.25, 2), r - round(r * 0.25, 2), p_caddie)
  returning * into b;
  return b;
end $$;

-- Only the requested caddie can accept a requested loop.
create or replace function claim_loop(p_booking bigint)
returns bookings language plpgsql security definer set search_path = public as $$
declare b bookings;
begin
  if not exists (select 1 from caddie_applications where user_id = auth.uid() and status = 'approved') then
    raise exception 'only approved caddies can claim loops';
  end if;
  update bookings set status = 'claimed', caddie_id = auth.uid(), claimed_at = now()
  where id = p_booking and status = 'open' and golfer_id <> auth.uid()
    and (requested_caddie is null or requested_caddie = auth.uid())
    and course_id in (select course_id from caddie_courses where caddie_id = auth.uid())
  returning * into b;
  if not found then raise exception 'loop is no longer open'; end if;
  return b;
end $$;

drop policy if exists "see bookings" on bookings;
create policy "see bookings" on bookings for select using (
  golfer_id = auth.uid() or caddie_id = auth.uid() or is_owner()
  or (status = 'open' and (requested_caddie is null or requested_caddie = auth.uid())
      and course_id in (select course_id from caddie_courses where caddie_id = auth.uid())));

-- The golfer sees the name of the caddie they requested while waiting.
drop policy if exists "golfer sees requested caddie" on profiles;
create policy "golfer sees requested caddie" on profiles for select using (
  id in (select requested_caddie from bookings where golfer_id = auth.uid()));

grant execute on all functions in schema public to authenticated;

-- ===== migrations/20261220000500_caddie_online.sql =====
-- Caddies go online (Carter, 2026-12-20): an approved caddie flips "Go online" in the Caddie tab.
-- Only online caddies show up in "Choose your caddie". A golfer's pick goes to that caddie as a request,
-- which they accept or decline. A declined request goes to every caddie at the course at the standard price.

alter table profiles add column if not exists available boolean not null default false;

create or replace function set_available(p_on boolean)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if p_on and not exists (select 1 from caddie_applications where user_id = auth.uid() and status = 'approved') then
    raise exception 'only approved caddies can go online';
  end if;
  update profiles set available = p_on where id = auth.uid();
  return p_on;
end $$;

-- Same as before, plus: only caddies who are online.
create or replace function available_caddies(p_course int, p_tee_time timestamptz)
returns table (caddie_id uuid, full_name text, photo_url text, bio text, rating numeric, loops int, demand_add numeric)
language sql stable security definer set search_path = public as $$
  with c as (
    select p.id, p.full_name, p.photo_url, p.bio,
      (select round(avg(r.stars)::numeric, 2) from ratings r join bookings x on x.id = r.booking_id where x.caddie_id = p.id) as rating,
      (select count(*)::int from bookings x where x.caddie_id = p.id and x.status = 'completed') as loops
    from caddie_courses cc
    join caddie_applications a on a.user_id = cc.caddie_id and a.status = 'approved'
    join profiles p on p.id = cc.caddie_id
    where cc.course_id = p_course
      and p.available
      and p.id is distinct from auth.uid()
      and not exists (
        select 1 from bookings x
        where ((x.caddie_id = p.id and x.status in ('claimed', 'checked_in', 'on_course'))
            or (x.requested_caddie = p.id and x.status = 'open'))
          and abs(extract(epoch from x.tee_time - p_tee_time)) < 5 * 3600)
  )
  select id, full_name, photo_url, bio, rating, loops, demand_add(rating, loops)
  from c order by rating desc nulls last, loops desc, full_name;
$$;

-- The map's "N caddies" count only online caddies.
create or replace function caddies_per_course()
returns table (course_id int, caddies int)
language sql stable security definer set search_path = public as $$
  select cc.course_id, count(*)::int
  from caddie_courses cc
  join caddie_applications a on a.user_id = cc.caddie_id and a.status = 'approved'
  join profiles p on p.id = cc.caddie_id and p.available
  group by cc.course_id;
$$;

-- Decline a request sent to you: it goes to every caddie at the course, without the in-demand add-on.
create or replace function decline_loop(p_booking bigint)
returns bookings language plpgsql security definer set search_path = public as $$
declare b bookings; r numeric;
begin
  select * into b from bookings where id = p_booking and status = 'open' and requested_caddie = auth.uid() for update;
  if not found then raise exception 'no open request for you on this loop'; end if;
  r := b.rate - b.demand_add;
  update bookings set requested_caddie = null, demand_add = 0, rate = r,
    owner_cut = round(r * 0.25, 2), caddie_share = r - round(r * 0.25, 2)
  where id = p_booking returning * into b;
  return b;
end $$;

grant execute on all functions in schema public to authenticated;

-- A caddie sees the name of a golfer who picked them.
drop policy if exists "caddie sees golfer who picked them" on profiles;
create policy "caddie sees golfer who picked them" on profiles for select using (
  id in (select golfer_id from bookings where requested_caddie = auth.uid() and status = 'open'));

-- ===== migrations/20261220000600_auto_approve.sql =====
-- Auto-approve (Carter, 2026-12-20): a caddie who passes both tests (5 of 6 each) is approved right away.
-- No owner review step. The owner can still remove a caddie from Owner tools.

create or replace function submit_test(p_test text, p_answers int[])
returns table (score int, out_of int, passed boolean, status application_status)
language plpgsql security definer set search_path = public as $$
declare k int[]; s int := 0; a caddie_applications;
begin
  select * into a from caddie_applications where user_id = auth.uid();
  if not found then raise exception 'start your application first'; end if;
  if p_test = 'rules' then
    if a.status <> 'test_rules' then raise exception 'Test 1 is not open right now'; end if;
    k := array[2, 1, 1, 1, 1, 2];
  elsif p_test = 'skills' then
    if a.status <> 'test_skills' then raise exception 'Test 2 is not open right now'; end if;
    k := array[2, 1, 1, 1, 1, 1];
  else raise exception 'unknown test';
  end if;
  for i in 1 .. array_length(k, 1) loop
    if p_answers[i] = k[i] then s := s + 1; end if;
  end loop;
  score := s; out_of := array_length(k, 1); passed := s >= 5;
  insert into test_attempts (user_id, test, score, out_of, passed) values (auth.uid(), p_test, s, out_of, passed);
  if passed then
    update caddie_applications set
      status = case when p_test = 'rules' then 'test_skills'::application_status else 'approved'::application_status end,
      submitted_at = case when p_test = 'skills' then now() else submitted_at end,
      reviewed_at = case when p_test = 'skills' then now() else reviewed_at end
    where user_id = auth.uid();
  end if;
  select c.status into status from caddie_applications c where c.user_id = auth.uid();
  return next;
end $$;

grant execute on all functions in schema public to authenticated;

-- ===== migrations/20261220000700_decline_any.sql =====
-- Every loop has Accept and Decline (Carter, 2026-12-20).
-- Declining a loop that was sent to you: it goes to every caddie at the course, without the in-demand add-on.
-- Declining a loop open to all caddies: it disappears for you only; other caddies can still accept it.

create table if not exists loop_declines (
  booking_id bigint not null references bookings (id) on delete cascade,
  caddie_id uuid not null references profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (booking_id, caddie_id)
);
alter table loop_declines enable row level security;
drop policy if exists "own declines" on loop_declines;
create policy "own declines" on loop_declines for select using (caddie_id = auth.uid() or is_owner());
grant select on loop_declines to authenticated;

create or replace function decline_loop(p_booking bigint)
returns bookings language plpgsql security definer set search_path = public as $$
declare b bookings; r numeric;
begin
  select * into b from bookings where id = p_booking and status = 'open' for update;
  if not found then raise exception 'this loop is no longer open'; end if;
  if b.requested_caddie = auth.uid() then
    r := b.rate - b.demand_add;
    update bookings set requested_caddie = null, demand_add = 0, rate = r,
      owner_cut = round(r * 0.25, 2), caddie_share = r - round(r * 0.25, 2)
    where id = p_booking returning * into b;
  elsif b.requested_caddie is null
    and b.course_id in (select course_id from caddie_courses where caddie_id = auth.uid()) then
    insert into loop_declines (booking_id, caddie_id) values (p_booking, auth.uid()) on conflict do nothing;
  else
    raise exception 'no open request for you on this loop';
  end if;
  return b;
end $$;

-- Open loops you declined no longer show for you.
drop policy if exists "see bookings" on bookings;
create policy "see bookings" on bookings for select using (
  golfer_id = auth.uid() or caddie_id = auth.uid() or is_owner()
  or (status = 'open' and (requested_caddie is null or requested_caddie = auth.uid())
      and course_id in (select course_id from caddie_courses where caddie_id = auth.uid())
      and not exists (select 1 from loop_declines d where d.booking_id = bookings.id and d.caddie_id = auth.uid())));

-- A caddie who declined can't then claim it by accident.
create or replace function claim_loop(p_booking bigint)
returns bookings language plpgsql security definer set search_path = public as $$
declare b bookings;
begin
  if not exists (select 1 from caddie_applications where user_id = auth.uid() and status = 'approved') then
    raise exception 'only approved caddies can claim loops';
  end if;
  update bookings set status = 'claimed', caddie_id = auth.uid(), claimed_at = now()
  where id = p_booking and status = 'open' and golfer_id <> auth.uid()
    and (requested_caddie is null or requested_caddie = auth.uid())
    and course_id in (select course_id from caddie_courses where caddie_id = auth.uid())
    and not exists (select 1 from loop_declines d where d.booking_id = p_booking and d.caddie_id = auth.uid())
  returning * into b;
  if not found then raise exception 'loop is no longer open'; end if;
  return b;
end $$;

grant execute on all functions in schema public to authenticated;

-- ===== migrations/20261220000800_payments.sql =====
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

-- ===== migrations/20261220000900_pay_on_accept.sql =====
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

-- ===== migrations/20261221000000_service_role_grants.sql =====
-- New Supabase projects don't give the server role (used by the payments function with the secret key)
-- access to tables made in the SQL editor. Grant it, plus read access on loop_declines for the RLS check.
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
grant select on loop_declines to anon;
