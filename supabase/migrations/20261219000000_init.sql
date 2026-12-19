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
