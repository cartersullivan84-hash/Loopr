-- Booking + claim flow. Run after stub_auth.sql, the migration and seed.sql on an empty local database.
insert into auth.users (id) values ('00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-00000000000b'), ('00000000-0000-0000-0000-00000000000c');
update profiles set role = 'caddie' where id in ('00000000-0000-0000-0000-00000000000b','00000000-0000-0000-0000-00000000000c');
insert into caddie_applications (user_id, status) values ('00000000-0000-0000-0000-00000000000b','approved'), ('00000000-0000-0000-0000-00000000000c','test_rules');
insert into caddie_courses select '00000000-0000-0000-0000-00000000000b', id from courses where name = 'Belmont';
update profiles set available = true where id = '00000000-0000-0000-0000-00000000000b';
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ begin update profiles set card_last4 = '4242' where id = auth.uid(); raise exception 'FAIL: user faked a card'; exception when others then
  if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: user cannot fake a card (%)', sqlerrm; end $$;
reset request.jwt.claim.sub;
update profiles set card_brand = 'visa', card_last4 = '4242';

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
do $$ begin perform advance_loop(1); raise exception 'FAIL: started unpaid loop'; exception when others then
  if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: unpaid loop cannot start (%)', sqlerrm; end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select case when count(*) = 0 then 'ok' else 'FAIL' end as caddie_hidden_until_paid from caddie_card(1);
reset request.jwt.claim.sub;
update bookings set paid_at = now() where id = 1;  -- the payments function does this after Stripe confirms
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select status from advance_loop(1);
select status from advance_loop(1);
select case when status = 'completed' then 'ok' else 'FAIL' end as advanced_to_done from advance_loop(1);
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select case when tip = 30 then 'ok' else 'FAIL' end as tip_saved from finish_round(1, 30, 5, 'Great reads');
select case when stars = 5 then 'ok' else 'FAIL' end as rating_saved from ratings where booking_id = 1;
select case when rating = 5 and loops = 1 then 'ok' else 'FAIL' end as caddie_card from caddie_card(1);
select case when caddies = 1 then 'ok' else 'FAIL' end as caddies_nearby from caddies_per_course();

-- ===== Caddie side (one app) =====
reset request.jwt.claim.sub;
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000000d1'), ('00000000-0000-0000-0000-0000000000ff');
update profiles set role = 'owner', full_name = 'Owner' where id = '00000000-0000-0000-0000-0000000000ff';
update profiles set full_name = 'Dana Applicant', phone = '630-555-0101', card_brand = 'visa', card_last4 = '4242' where id = '00000000-0000-0000-0000-0000000000d1';
update profiles set full_name = 'Gary Golfer', phone = '630-555-0199' where id = '00000000-0000-0000-0000-00000000000a';

set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d1';
select status from start_application('Caddied 2 summers at Medinah', '{"weekends": true}', array[(select id from courses where name = 'Belmont')]);
do $$ begin perform submit_test('skills', array[2,1,1,1,1,1]); raise exception 'FAIL: skipped Test 1'; exception when others then
  if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: Test 2 locked until Test 1 (%)', sqlerrm; end $$;
select case when not passed and status = 'test_rules' then 'ok' else 'FAIL' end as test1_fail from submit_test('rules', array[0,0,0,0,0,0]);
select case when passed and status = 'test_skills' then 'ok' else 'FAIL' end as test1_pass from submit_test('rules', array[2,1,1,1,1,2]);
select case when passed and status = 'approved' then 'ok' else 'FAIL' end as test2_pass_auto_approved from submit_test('skills', array[2,1,1,1,1,0]);
do $$ begin perform review_caddie(auth.uid(), true); raise exception 'FAIL: applicant approved self'; exception when others then
  if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: self-approval blocked (%)', sqlerrm; end $$;

set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000ff';
select case when count(*) = 1 then 'ok' else 'FAIL' end as owner_sees_queue from caddie_applicants() where status = 'approved' and skills_score = 5;
select case when status = 'approved' then 'ok' else 'FAIL' end as owner_approves from review_caddie('00000000-0000-0000-0000-0000000000d1', true);

-- Golfer books at Belmont; the new caddie accepts it; both get contact info.
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select id as new_booking from create_booking((select id from courses where name='Belmont'), '2027-05-03 08:00-05', 18, 'single', false) \gset
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d1';
select case when status = 'claimed' then 'ok' else 'FAIL' end as new_caddie_claims from claim_loop(:new_booking);
select case when count(*) = 0 then 'ok' else 'FAIL' end as no_contact_before_pay from round_contact(:new_booking);
reset request.jwt.claim.sub;
update bookings set paid_at = now() where id = :new_booking;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d1';
select case when full_name = 'Gary Golfer' and phone = '630-555-0199' then 'ok' else 'FAIL' end as caddie_gets_golfer_contact from round_contact(:new_booking);
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select case when full_name = 'Dana Applicant' and phone = '630-555-0101' then 'ok' else 'FAIL' end as golfer_gets_caddie_contact from round_contact(:new_booking);
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select case when count(*) = 0 then 'ok' else 'FAIL' end as stranger_gets_no_contact from round_contact(:new_booking);

-- A caddie can't accept their own booking.
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d1';
select id as own_booking from create_booking((select id from courses where name='Belmont'), '2027-05-04 08:00-05', 18, 'single', false) \gset
do $$ begin perform claim_loop(currval('bookings_id_seq')); raise exception 'FAIL: claimed own booking'; exception when others then
  if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: own booking blocked (%)', sqlerrm; end $$;
select case when upcoming = 1 then 'ok' else 'FAIL' end as caddie_stats from my_caddie_stats();

-- ===== Pick your caddie =====
-- Dana is offline, so only caddie b shows on a free day; then Dana goes online.
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select case when count(*) = 1 then 'ok' else 'FAIL' end as offline_caddie_hidden
  from available_caddies((select id from courses where name='Belmont'), '2027-05-05 08:00-05');
do $$ begin perform set_available(true); raise exception 'FAIL: golfer went online'; exception when others then
  if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: non-caddie cannot go online (%)', sqlerrm; end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d1';
select case when set_available(true) then 'ok' else 'FAIL' end as caddie_goes_online;
select case when demand_add(5.0, 186) = 4 and demand_add(4.85, 61) = 2 and demand_add(4.7, 300) = 0 and demand_add(null, 0) = 0
  then 'ok' else 'FAIL' end as demand_tiers;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
-- Dana (d1) has a loop at 8am on May 3, so only caddie b is free at 10am.
select case when count(*) = 1 and bool_and(caddie_id = '00000000-0000-0000-0000-00000000000b') then 'ok' else 'FAIL' end as busy_caddie_hidden
  from available_caddies((select id from courses where name='Belmont'), '2027-05-03 10:00-05');
-- On a free day both show, rated caddie first.
select case when string_agg(caddie_id::text, ',' order by ord) = '00000000-0000-0000-0000-00000000000b,00000000-0000-0000-0000-0000000000d1' then 'ok' else 'FAIL' end as best_rated_first
  from (select caddie_id, row_number() over () ord from available_caddies((select id from courses where name='Belmont'), '2027-05-05 08:00-05')) x;
do $$ begin perform create_booking((select id from courses where name='Belmont'), '2027-05-03 09:00-05', 18, 'single', false, 'caddie', 1, '00000000-0000-0000-0000-0000000000d1');
  raise exception 'FAIL: booked a busy caddie'; exception when others then
  if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: busy caddie blocked (%)', sqlerrm; end $$;
select id as picked from create_booking((select id from courses where name='Belmont'), '2027-05-05 08:00-05', 18, 'single', false, 'caddie', 1, '00000000-0000-0000-0000-00000000000b') \gset
select case when requested_caddie = '00000000-0000-0000-0000-00000000000b' and rate = 22.63 and demand_add = 0 then 'ok' else 'FAIL' end as picked_booking from bookings where id = :picked;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d1';
do $$ begin perform claim_loop(currval('bookings_id_seq')); raise exception 'FAIL: other caddie took a requested loop'; exception when others then
  if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: only the picked caddie can accept (%)', sqlerrm; end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select case when status = 'claimed' then 'ok' else 'FAIL' end as picked_caddie_accepts from claim_loop(:picked);

-- Decline: Dana is requested, declines; the loop opens to everyone without the add-on.
reset request.jwt.claim.sub;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select id as req from create_booking((select id from courses where name='Belmont'), '2027-05-06 08:00-05', 18, 'single', false, 'caddie', 1, '00000000-0000-0000-0000-0000000000d1') \gset
reset request.jwt.claim.sub;
update bookings set demand_add = 2, rate = rate + 2 where id = :req;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$ begin perform decline_loop(currval('bookings_id_seq')); raise exception 'FAIL: wrong caddie declined'; exception when others then
  if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: only the requested caddie can decline (%)', sqlerrm; end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d1';
select case when requested_caddie is null and demand_add = 0 and rate = 22.63 and caddie_share = 16.97 then 'ok' else 'FAIL' end as declined_goes_to_all from decline_loop(:req);
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select case when status = 'claimed' then 'ok' else 'FAIL' end as other_caddie_takes_declined from claim_loop(:req);

-- Decline a loop open to all: hidden for that caddie only.
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select id as anyloop from create_booking((select id from courses where name='Belmont'), '2027-05-08 08:00-05', 18, 'single', false) \gset
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d1';
select case when requested_caddie is null then 'ok' else 'FAIL' end as decline_open_loop from decline_loop(:anyloop);
select case when count(*) = 1 then 'ok' else 'FAIL' end as decline_saved from loop_declines where booking_id = :anyloop;
do $$ begin perform claim_loop(currval('bookings_id_seq')); raise exception 'FAIL: claimed a declined loop'; exception when others then
  if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: declined loop stays hidden (%)', sqlerrm; end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select case when status = 'claimed' then 'ok' else 'FAIL' end as others_still_accept from claim_loop(:anyloop);

-- Caddie releases an unpaid loop: it opens to others again.
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select id as unpaid from create_booking((select id from courses where name='Belmont'), '2027-05-09 08:00-05', 18, 'single', false) \gset
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d1';
select status from claim_loop(:unpaid);
select case when status = 'open' and caddie_id is null then 'ok' else 'FAIL' end as release_unpaid from release_loop(:unpaid);
-- Golfer can't cancel a paid round here (must refund through the payments function).
reset request.jwt.claim.sub;
update bookings set status = 'claimed', caddie_id = '00000000-0000-0000-0000-00000000000b', paid_at = now() where id = :unpaid;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ begin perform cancel_booking(currval('bookings_id_seq')); raise exception 'FAIL: cancelled paid round without refund'; exception when others then
  if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok: paid cancel goes through refund (%)', sqlerrm; end $$;
