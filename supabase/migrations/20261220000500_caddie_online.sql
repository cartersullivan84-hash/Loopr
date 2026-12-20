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
