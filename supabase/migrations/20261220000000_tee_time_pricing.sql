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
