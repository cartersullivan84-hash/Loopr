-- Caddie side inside the one Loopr app (Carter, 2026-12-20):
-- any golfer can apply under Account, pass Test 1 (rules) and Test 2 (skills), the owner approves,
-- then a Caddie tab lets them accept loops, run their rounds, see rating/earnings, and set photo + bio.
-- Golfer and caddie can call/text each other once a loop is accepted.

alter table profiles add column if not exists bio text;
alter table caddie_applications add column if not exists submitted_at timestamptz;

-- 1. Start (or update) an application: experience, availability, home courses. Moves to Test 1.
create or replace function start_application(p_experience text, p_availability jsonb, p_courses int[])
returns caddie_applications language plpgsql security definer set search_path = public as $$
declare a caddie_applications;
begin
  if auth.uid() is null then raise exception 'please log in first'; end if;
  if coalesce(array_length(p_courses, 1), 0) = 0 then raise exception 'pick at least one course'; end if;
  insert into caddie_applications (user_id, status, experience, availability)
  values (auth.uid(), 'test_rules', p_experience, coalesce(p_availability, '{}'))
  on conflict (user_id) do update
    set experience = excluded.experience, availability = excluded.availability,
        status = case when caddie_applications.status in ('applying', 'rejected') then 'test_rules'::application_status
                      else caddie_applications.status end
  returning * into a;
  delete from caddie_courses where caddie_id = auth.uid();
  insert into caddie_courses (caddie_id, course_id) select auth.uid(), unnest(p_courses);
  return a;
end $$;

-- 2. Grade a test on the server (the answer key never reaches the app). Pass = 5 of 6.
create or replace function submit_test(p_test text, p_answers int[])
returns table (score int, out_of int, passed boolean, status application_status)
language plpgsql security definer set search_path = public as $$
declare k int[]; s int := 0; a caddie_applications;
begin
  select * into a from caddie_applications where user_id = auth.uid();
  if not found then raise exception 'start your application first'; end if;
  if p_test = 'rules' then
    if a.status <> 'test_rules' then raise exception 'Test 1 is not open right now'; end if;
    k := array[2, 1, 1, 1, 1, 2];
  elsif p_test = 'skills' then
    if a.status <> 'test_skills' then raise exception 'Test 2 is not open right now'; end if;
    k := array[2, 1, 1, 1, 1, 1];
  else raise exception 'unknown test';
  end if;
  for i in 1 .. array_length(k, 1) loop
    if p_answers[i] = k[i] then s := s + 1; end if;
  end loop;
  score := s; out_of := array_length(k, 1); passed := s >= 5;
  insert into test_attempts (user_id, test, score, out_of, passed) values (auth.uid(), p_test, s, out_of, passed);
  if passed then
    update caddie_applications set
      status = case when p_test = 'rules' then 'test_skills'::application_status else 'in_review'::application_status end,
      submitted_at = case when p_test = 'skills' then now() else submitted_at end
    where user_id = auth.uid();
  end if;
  select c.status into status from caddie_applications c where c.user_id = auth.uid();
  return next;
end $$;

-- 3. Owner approves or rejects.
create or replace function review_caddie(p_user uuid, p_approve boolean)
returns caddie_applications language plpgsql security definer set search_path = public as $$
declare a caddie_applications;
begin
  if not is_owner() then raise exception 'only owners can review caddies'; end if;
  update caddie_applications
    set status = case when p_approve then 'approved'::application_status else 'rejected'::application_status end,
        reviewed_by = auth.uid(), reviewed_at = now()
  where user_id = p_user returning * into a;
  if not found then raise exception 'application not found'; end if;
  return a;
end $$;

-- Owner's review list, with names and test scores.
create or replace function caddie_applicants()
returns table (user_id uuid, full_name text, phone text, photo_url text, status application_status, experience text,
               courses text, rules_score int, skills_score int, submitted_at timestamptz)
language sql stable security definer set search_path = public as $$
  select a.user_id, p.full_name, p.phone, p.photo_url, a.status, a.experience,
    (select string_agg(c.name, ', ' order by c.name) from caddie_courses cc join courses c on c.id = cc.course_id where cc.caddie_id = a.user_id),
    (select max(t.score) from test_attempts t where t.user_id = a.user_id and t.test = 'rules'),
    (select max(t.score) from test_attempts t where t.user_id = a.user_id and t.test = 'skills'),
    a.submitted_at
  from caddie_applications a join profiles p on p.id = a.user_id
  where is_owner()
  order by (a.status = 'in_review') desc, a.submitted_at desc nulls last;
$$;

-- 4. A caddie can't accept their own booking.
create or replace function claim_loop(p_booking bigint)
returns bookings language plpgsql security definer set search_path = public as $$
declare b bookings;
begin
  if not exists (select 1 from caddie_applications where user_id = auth.uid() and status = 'approved') then
    raise exception 'only approved caddies can claim loops';
  end if;
  update bookings set status = 'claimed', caddie_id = auth.uid(), claimed_at = now()
  where id = p_booking and status = 'open' and golfer_id <> auth.uid()
    and course_id in (select course_id from caddie_courses where caddie_id = auth.uid())
  returning * into b;
  if not found then raise exception 'loop is no longer open'; end if;
  return b;
end $$;

-- Caddie sees the name/photo of golfers on their loops.
drop policy if exists "caddie sees their golfer" on profiles;
create policy "caddie sees their golfer" on profiles for select using (
  id in (select golfer_id from bookings where caddie_id = auth.uid()));

-- 5. Call / text: the other person's name and phone, only while the loop is active.
create or replace function round_contact(p_booking bigint)
returns table (full_name text, phone text, photo_url text, role text)
language sql stable security definer set search_path = public as $$
  select p.full_name, p.phone, p.photo_url, case when b.golfer_id = auth.uid() then 'caddie' else 'golfer' end
  from bookings b
  join profiles p on p.id = case when b.golfer_id = auth.uid() then b.caddie_id else b.golfer_id end
  where b.id = p_booking and auth.uid() in (b.golfer_id, b.caddie_id)
    and b.status in ('claimed', 'checked_in', 'on_course');
$$;

-- 6. Caddie dashboard numbers.
create or replace function my_caddie_stats()
returns table (rating numeric, ratings int, loops int, earned numeric, earned_week numeric, upcoming int)
language sql stable security definer set search_path = public as $$
  select
    (select round(avg(r.stars)::numeric, 2) from ratings r join bookings b on b.id = r.booking_id where b.caddie_id = auth.uid()),
    (select count(*)::int from ratings r join bookings b on b.id = r.booking_id where b.caddie_id = auth.uid()),
    (select count(*)::int from bookings where caddie_id = auth.uid() and status = 'completed'),
    (select coalesce(sum(caddie_share + tip), 0) from bookings where caddie_id = auth.uid() and status = 'completed'),
    (select coalesce(sum(caddie_share + tip), 0) from bookings where caddie_id = auth.uid() and status = 'completed'
       and tee_time >= date_trunc('week', now())),
    (select count(*)::int from bookings where caddie_id = auth.uid() and status in ('claimed', 'checked_in', 'on_course'));
$$;

-- caddie_card now includes the bio.
drop function if exists caddie_card(bigint);
create or replace function caddie_card(p_booking bigint)
returns table (caddie_id uuid, full_name text, photo_url text, bio text, rating numeric, loops int, caddie_since date)
language sql stable security definer set search_path = public as $$
  select p.id, p.full_name, p.photo_url, p.bio,
    (select round(avg(r.stars)::numeric, 2) from ratings r join bookings x on x.id = r.booking_id where x.caddie_id = p.id),
    (select count(*)::int from bookings x where x.caddie_id = p.id and x.status = 'completed'),
    p.created_at::date
  from bookings b join profiles p on p.id = b.caddie_id
  where b.id = p_booking and (b.golfer_id = auth.uid() or is_owner());
$$;

grant execute on all functions in schema public to authenticated;
