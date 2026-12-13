-- =====================================================================
-- MotorHealth database — run once in Supabase → SQL Editor → New query
-- =====================================================================

-- 1. Readings table: one row every 3 seconds from the device
create table if not exists public.readings (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),
  device_id   text        not null,
  vel_rms     real        not null,   -- mm/s RMS
  vel_ewma    real        not null,   -- mm/s, smoothed
  baseline    real        not null,   -- mm/s, learned healthy level
  ratio       real,                   -- vel_ewma / baseline
  temp_c      real        not null,   -- °C
  temp_rate   real,                   -- °C per minute (optional, dashboard can compute)
  status      text check (status in ('NORMAL','WARNING','ALARM')),
  battery_v   real,
  battery_pct smallint,
  rssi        smallint,               -- Wi-Fi dBm
  event       text                    -- e.g. BASELINE_RELEARN, MOTOR_STOPPED, SENSOR_FAULT
);
create index if not exists readings_device_time on public.readings (device_id, created_at desc);

-- 2. Secret token per device (nobody can read this table from the website)
create table if not exists public.device_tokens (
  device_id text primary key,
  token     text not null
);
alter table public.device_tokens enable row level security;   -- no policies = no public access

-- Change the token below to your own long random string, and put the SAME
-- string in the firmware (secrets.h). Do not commit the real token to GitHub.
insert into public.device_tokens (device_id, token)
values ('M-01', 'CHANGE-ME-to-a-long-random-string')
on conflict (device_id) do update set token = excluded.token;

-- 3. Checks the x-device-token header sent by the ESP32
create or replace function public.device_token_ok(dev text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.device_tokens t
    where t.device_id = dev
      and t.token = coalesce(current_setting('request.headers', true)::json ->> 'x-device-token', '')
  );
$$;

-- 4. Row-level security: anyone can read, only a device with its token can insert
alter table public.readings enable row level security;

drop policy if exists "public can read readings" on public.readings;
create policy "public can read readings" on public.readings
  for select to anon, authenticated using (true);

drop policy if exists "device can insert with token" on public.readings;
create policy "device can insert with token" on public.readings
  for insert to anon with check (public.device_token_ok(device_id));
-- No update or delete policies: readings cannot be changed or removed from outside.

-- 5. Live updates to the dashboard
alter publication supabase_realtime add table public.readings;

-- 6. Optional: keep 30 days of data (run manually, or schedule with pg_cron)
-- delete from public.readings where created_at < now() - interval '30 days';
