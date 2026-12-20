-- Auto-approve (Carter, 2026-12-20): a caddie who passes both tests (5 of 6 each) is approved right away.
-- No owner review step. The owner can still remove a caddie from Owner tools.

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
      status = case when p_test = 'rules' then 'test_skills'::application_status else 'approved'::application_status end,
      submitted_at = case when p_test = 'skills' then now() else submitted_at end,
      reviewed_at = case when p_test = 'skills' then now() else reviewed_at end
    where user_id = auth.uid();
  end if;
  select c.status into status from caddie_applications c where c.user_id = auth.uid();
  return next;
end $$;

grant execute on all functions in schema public to authenticated;
