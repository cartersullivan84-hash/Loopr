-- Booking + claim flow. Run after stub_auth.sql, the migration and seed.sql on an empty local database.
insert into auth.users (id) values ('00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-00000000000b'), ('00000000-0000-0000-0000-00000000000c');
update profiles set role = 'caddie' where id in ('00000000-0000-0000-0000-00000000000b','00000000-0000-0000-0000-00000000000c');
insert into caddie_applications (user_id, status) values ('00000000-0000-0000-0000-00000000000b','approved'), ('00000000-0000-0000-0000-00000000000c','test_rules');
insert into caddie_courses select '00000000-0000-0000-0000-00000000000b', id from courses where name = 'Belmont';

set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
-- Saturday 8am Chicago time: weekend add-on applies
select case when rate = 37.63 then 'ok' else 'FAIL' end as weekend_booking, rate from create_booking((select id from courses where name='Belmont'), '2027-05-01 08:00-05', 18, 'single', false);

set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
do $$ begin perform claim_loop(1); raise exception 'FAIL: unapproved caddie claimed'; exception when others then
  if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: unapproved caddie blocked (%)', sqlerrm; end $$;

set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select case when status = 'claimed' then 'ok' else 'FAIL' end as approved_claim from claim_loop(1);
do $$ begin perform claim_loop(1); raise exception 'FAIL: double claim'; exception when others then
  if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: second claim blocked (%)', sqlerrm; end $$;

-- Golfer can't make themselves an owner.
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ begin update profiles set role = 'owner' where id = auth.uid(); raise exception 'FAIL: golfer became owner'; exception when others then
  if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: role change blocked (%)', sqlerrm; end $$;

-- Tip only after the round; then tip + rating saved.
do $$ begin perform finish_round(1, 30, 5); raise exception 'FAIL: tipped before round'; exception when others then
  if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: early tip blocked (%)', sqlerrm; end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select status from advance_loop(1);
select status from advance_loop(1);
select case when status = 'completed' then 'ok' else 'FAIL' end as advanced_to_done from advance_loop(1);
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select case when tip = 30 then 'ok' else 'FAIL' end as tip_saved from finish_round(1, 30, 5, 'Great reads');
select case when stars = 5 then 'ok' else 'FAIL' end as rating_saved from ratings where booking_id = 1;
select case when rating = 5 and loops = 1 then 'ok' else 'FAIL' end as caddie_card from caddie_card(1);
select case when caddies = 1 then 'ok' else 'FAIL' end as caddies_nearby from caddies_per_course();
