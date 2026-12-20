-- Let the app's logins reach the tables. Row-level security policies still decide which rows each person sees.
-- (New Supabase projects don't grant these automatically for tables made in the SQL editor.)
grant usage on schema public to anon, authenticated;
grant select on all tables in schema public to anon, authenticated;
grant insert, update on profiles, caddie_applications, ratings to authenticated;
grant usage on all sequences in schema public to authenticated;
grant execute on all functions in schema public to authenticated;
