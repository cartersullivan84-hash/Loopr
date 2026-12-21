-- New Supabase projects don't give the server role (used by the payments function with the secret key)
-- access to tables made in the SQL editor. Grant it, plus read access on loop_declines for the RLS check.
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
grant select on loop_declines to anon;
