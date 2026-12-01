-- RoadLog database schema for Supabase.
-- Run this once in Supabase: SQL Editor > New query > paste > Run.

-- 1. Driver profile, one row per user (the photo is a small base64 JPEG).
create table if not exists public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  full_name  text not null default '',
  phone      text not null default '',
  vehicle    text not null default '',
  plate      text not null default '',
  avatar     text,
  updated_at timestamptz not null default now()
);

-- 2. Journeys. "km" is calculated by the database from the two readings.
create table if not exists public.trips (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  trip_date   date not null,
  start_time  time not null,
  start_km    numeric(10,1) not null check (start_km >= 0),
  start_area  text not null,
  end_date    date,
  end_time    time,
  end_km      numeric(10,1),
  end_area    text,
  km          numeric(10,1) generated always as (end_km - start_km) stored,
  is_example  boolean not null default false,
  created_at  timestamptz not null default now(),
  constraint end_not_before_start check (end_km is null or end_km >= start_km)
);
create index if not exists trips_user_date_idx on public.trips (user_id, trip_date, start_time);

-- 3. Row level security: every user can only see and change their own rows.
alter table public.profiles enable row level security;
alter table public.trips    enable row level security;

drop policy if exists "profiles: own rows" on public.profiles;
create policy "profiles: own rows" on public.profiles
  for all to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

drop policy if exists "trips: own rows" on public.trips;
create policy "trips: own rows" on public.trips
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- 4. Create an empty profile when someone signs up (uses the name from the sign-up form).
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', ''))
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 5. Permissions. Newer Supabase projects do not give the app access to new tables
--    automatically, which causes "permission denied for table trips".
--    Row level security above still limits every user to their own rows.
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.profiles to authenticated;
grant select, insert, update, delete on public.trips    to authenticated;
