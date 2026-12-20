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
