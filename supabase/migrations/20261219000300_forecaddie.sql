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
