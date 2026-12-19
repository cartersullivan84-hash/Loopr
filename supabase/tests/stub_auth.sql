-- Local-only stand-in for Supabase's auth schema so the migration can be tested with plain Postgres.
create schema if not exists auth;
create table if not exists auth.users (id uuid primary key);
create or replace function auth.uid() returns uuid language sql stable as
$$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
alter table auth.users add column if not exists raw_user_meta_data jsonb;
