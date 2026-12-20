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
