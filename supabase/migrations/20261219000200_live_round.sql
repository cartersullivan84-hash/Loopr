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
