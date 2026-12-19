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
