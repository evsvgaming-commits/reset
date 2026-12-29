-- Reset: phase 5. The program, slips and debriefs, the messaging window, and
-- the lock that lets rules get tighter but never looser while a program runs.

-- ---------------------------------------------------------------- tables

create table public.programs (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users (id) on delete cascade,
  length_days     int  not null check (length_days in (7, 14, 30)),
  start_day       date not null,               -- day 1
  started_at      timestamptz not null default now(),
  status          text not null default 'running' check (status in ('running', 'finished', 'ended')),
  ends_after_day  date,                        -- set when ended early: last day it holds
  finished_day    date                         -- the day the last clean day was banked
);
create index programs_user_idx on public.programs (user_id);
create unique index programs_one_running on public.programs (user_id) where status = 'running';

create table public.slips (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users (id) on delete cascade,
  program_id     uuid references public.programs (id) on delete set null,
  day            date not null,
  created_at     timestamptz not null default now(),
  kind           text not null check (kind in
                   ('logged', 'gave_in', 'blocker_off', 'blocker_removed', 'private_off', 'program_ended')),
  urge_id        uuid references public.urges (id) on delete set null,
  device_id      uuid references public.devices (id) on delete set null,
  what_happened  text,
  trigger        text check (trigger in ('bored', 'stuck', 'tired', 'avoiding', 'notification', 'habit')),
  plan_if        text,
  plan_then      text,
  debriefed_at   timestamptz
);
create index slips_user_day_idx on public.slips (user_id, day);
create index slips_program_idx on public.slips (program_id);
create index slips_urge_idx on public.slips (urge_id);
create index slips_device_idx on public.slips (device_id);
-- A blocker that stays off costs one slip a day, not one per page load.
create unique index slips_tamper_once_a_day
  on public.slips (user_id, kind, day, coalesce(device_id, '00000000-0000-0000-0000-000000000000'))
  where kind in ('blocker_off', 'blocker_removed', 'private_off');

create table public.messaging_windows (
  user_id     uuid not null references auth.users (id) on delete cascade,
  day         date not null,
  started_at  timestamptz not null default now(),
  ends_at     timestamptz not null,
  primary key (user_id, day)
);

-- The rule that has to be done before the messaging window opens.
alter table public.settings add column gate_rule_id uuid references public.rules (id) on delete set null;
create index settings_gate_rule_idx on public.settings (gate_rule_id);
update public.settings s set gate_rule_id = (
  select v.rule_id from public.rule_versions v
  where v.user_id = s.user_id and v.name = 'Homework before screens'
  order by v.effective_from limit 1);

alter table public.programs          enable row level security;
alter table public.slips             enable row level security;
alter table public.messaging_windows enable row level security;
create policy "read own" on public.programs          for select to authenticated using (user_id = (select auth.uid()));
create policy "read own" on public.slips             for select to authenticated using (user_id = (select auth.uid()));
create policy "read own" on public.messaging_windows for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.programs, public.slips, public.messaging_windows from anon;
revoke insert, update, delete, truncate on public.programs, public.slips, public.messaging_windows from authenticated;

-- ---------------------------------------------------------------- private helpers

create function private.running_program(p_user uuid) returns public.programs
language sql stable security definer set search_path = '' as $$
  select * from public.programs where user_id = p_user and status = 'running';
$$;

create function private.in_program(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.programs where user_id = p_user and status = 'running');
$$;

-- Completed days without a slip. Today is not banked until it is over.
-- Mirrors web/lib/domain/program.ts.
create function private.banked_days(p public.programs, p_today date) returns int
language sql stable security definer set search_path = '' as $$
  select count(*)::int from generate_series(p.start_day, p_today - 1, interval '1 day') d
  where not exists (select 1 from public.slips s where s.user_id = p.user_id and s.day = d::date);
$$;

create function private.add_slip(p_user uuid, p_kind text, p_day date, p_urge uuid, p_device uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.slips (user_id, program_id, day, kind, urge_id, device_id)
    values (p_user, (private.running_program(p_user)).id, p_day, p_kind, p_urge, p_device)
    on conflict do nothing;
end $$;

create function private.settle_program(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  p      public.programs := private.running_program(p_user);
  today  date := private.local_today(p_user);
  gone   timestamptz;
begin
  if p.id is null then
    return;
  end if;
  if p.ends_after_day is not null and today > p.ends_after_day then
    update public.programs set status = 'ended' where id = p.id;
    return;
  end if;
  -- No blocker left at all: every day it stays that way is a slip, also the
  -- days the app was not opened.
  if not exists (select 1 from public.devices where user_id = p_user and revoked_at is null) then
    select max(revoked_at) into gone from public.devices where user_id = p_user;
    insert into public.slips (user_id, program_id, day, kind)
      select p_user, p.id, d::date, 'blocker_removed'
      from generate_series(
        greatest(p.start_day, (gone at time zone private.user_tz(p_user))::date + 1), today, interval '1 day') d
      on conflict do nothing;
  end if;
  if private.banked_days(p, today) >= p.length_days then
    update public.programs set status = 'finished', finished_day = (
      select d::date from generate_series(p.start_day, today - 1, interval '1 day') d
      where not exists (select 1 from public.slips s where s.user_id = p_user and s.day = d::date)
      order by d offset p.length_days - 1 limit 1)
    where id = p.id;
  end if;
end $$;

-- Also settles the program now.
create or replace function private.settle(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.focus_sessions;
begin
  perform private.settle_program(p_user);
  select * into s from public.focus_sessions where user_id = p_user and status = 'running';
  if not found then
    return;
  end if;
  if s.kind = 'ladder' and now() >= s.planned_end then
    perform private.end_session(s.id, true, null, s.planned_end);
  elsif s.kind = 'baseline' and now() >= s.started_at + interval '3 hours' then
    perform private.end_session(s.id, true, null, s.started_at + interval '3 hours');
  end if;
end $$;

create function private.refuse_loosening() returns void
language plpgsql set search_path = '' as $$
begin
  raise exception 'Locked during the program. You can tighten, not loosen.';
end $$;

-- ---------------------------------------------------------------- program

create function public.start_program(p_days int) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  uid  uuid := private.require_user();
  d    public.devices;
  pid  uuid;
begin
  perform private.settle(uid);
  if private.in_program(uid) then
    raise exception 'A program is already running.';
  end if;
  if p_days is null or p_days not in (7, 14, 30) then
    raise exception 'Pick 7, 14 or 30 days.';
  end if;
  if exists (select 1 from public.slips where user_id = uid and debriefed_at is null) then
    raise exception 'Debrief first.';
  end if;
  if not exists (select 1 from public.devices where user_id = uid and revoked_at is null) then
    raise exception 'Pair a browser first.';
  end if;
  for d in select * from public.devices where user_id = uid and revoked_at is null order by created_at loop
    if d.version is null or string_to_array(regexp_replace(d.version, '[^0-9.]', '', 'g'), '.')::int[] < '{1,1,0}'::int[] then
      raise exception '%: update the extension first.', d.name;
    end if;
    if d.incognito is not true then
      raise exception '%: allow the extension in private windows first.', d.name;
    end if;
  end loop;
  if not exists (select 1 from public.devices
                 where user_id = uid and revoked_at is null and last_seen_at > now() - interval '24 hours') then
    raise exception 'No blocker has checked in today. Open the browser on your computer.';
  end if;
  insert into public.programs (user_id, length_days, start_day)
    values (uid, p_days, private.local_today(uid)) returning id into pid;
  return pid;
end $$;

-- Ending early costs a slip and the banked days, and only takes effect at midnight.
create function public.end_program() returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid  uuid := private.require_user();
  p    public.programs;
begin
  perform private.settle(uid);
  p := private.running_program(uid);
  if p.id is null or p.ends_after_day is not null then
    return;
  end if;
  perform private.add_slip(uid, 'program_ended', private.local_today(uid), null, null);
  update public.programs set ends_after_day = private.local_today(uid) where id = p.id;
end $$;

-- Changed your mind before midnight. The slip stays.
create function public.keep_program() returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_user();
begin
  perform private.settle(uid);
  update public.programs set ends_after_day = null where user_id = uid and status = 'running';
end $$;

-- ---------------------------------------------------------------- slips

create function public.log_slip() returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_user();
begin
  perform private.settle(uid);
  perform private.add_slip(uid, 'logged', private.local_today(uid), null, null);
end $$;

-- One debrief covers every slip that is waiting for one.
create function public.save_debrief(p_what text, p_trigger text, p_if text, p_then text) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_user();
begin
  if char_length(btrim(coalesce(p_what, ''))) < 3 then
    raise exception 'Write what happened.';
  end if;
  if p_trigger is null or p_trigger not in ('bored', 'stuck', 'tired', 'avoiding', 'notification', 'habit') then
    raise exception 'Pick a trigger.';
  end if;
  if char_length(btrim(coalesce(p_if, ''))) < 3 or char_length(btrim(coalesce(p_then, ''))) < 3 then
    raise exception 'Write both halves of the plan.';
  end if;
  update public.slips
    set what_happened = left(btrim(p_what), 500), trigger = p_trigger,
        plan_if = left(btrim(p_if), 200), plan_then = left(btrim(p_then), 200), debriefed_at = now()
    where user_id = uid and debriefed_at is null;
end $$;

-- The web app got no answer from a browser that is paired. Returns whether a
-- program is running, so the page can say so.
create function public.report_blocker_missing(p_device_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_user();
begin
  perform private.settle(uid);
  if not private.in_program(uid) or not exists (
    select 1 from public.devices where id = p_device_id and user_id = uid and revoked_at is null) then
    return false;
  end if;
  insert into public.blocker_events (user_id, device_id, kind) values (uid, p_device_id, 'no_answer');
  perform private.add_slip(uid, 'blocker_off', private.local_today(uid), null, p_device_id);
  return true;
end $$;

-- ---------------------------------------------------------------- messaging window

create function public.start_messaging_window() returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid    uuid := private.require_user();
  today  date := private.local_today(uid);
  g      public.rule_versions;
  mins   int;
begin
  perform private.settle(uid);
  if not private.in_program(uid) then
    raise exception 'No program running.';
  end if;
  if exists (select 1 from public.messaging_windows where user_id = uid and day = today) then
    raise exception 'Used today. One window a day.';
  end if;
  g := private.rule_version_on((select gate_rule_id from public.settings where user_id = uid), today);
  if g.rule_id is not null and not g.archived and extract(dow from today)::smallint = any (g.active_days)
     and not exists (select 1 from public.checkins where rule_id = g.rule_id and day = today) then
    raise exception '% first.', g.name;
  end if;
  select messaging_window_minutes into mins from public.settings_versions
    where user_id = uid and effective_from <= today order by effective_from desc limit 1;
  insert into public.messaging_windows (user_id, day, ends_at)
    values (uid, today, now() + make_interval(mins => coalesce(mins, 30)));
end $$;

-- Window length, effective tomorrow. During a program it can only get shorter.
create function public.save_messaging_window(p_minutes int) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid       uuid := private.require_user();
  tomorrow  date := private.local_today(uid) + 1;
  cur       public.settings_versions;
begin
  if p_minutes is null or p_minutes not between 5 and 240 then
    raise exception 'Window must be 5 to 240 minutes.';
  end if;
  select * into cur from public.settings_versions
    where user_id = uid and effective_from <= tomorrow order by effective_from desc limit 1;
  if private.in_program(uid) and p_minutes > cur.messaging_window_minutes then
    perform private.refuse_loosening();
  end if;
  insert into public.settings_versions (user_id, effective_from, focus_target_minutes, messaging_window_minutes)
    values (uid, tomorrow, coalesce(cur.focus_target_minutes, 90), p_minutes)
    on conflict (user_id, effective_from) do update set
      messaging_window_minutes = excluded.messaging_window_minutes, created_at = now();
end $$;

-- ---------------------------------------------------------------- the lock on existing functions

create or replace function public.uncheck_rule(p_rule_id uuid, p_day date) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid   uuid := private.require_user();
  lnow  timestamp := private.local_now(uid);
  today date := lnow::date;
  m     time := date_trunc('minute', lnow)::time;
  v     public.rule_versions;
  c     public.checkins;
begin
  if p_day is distinct from today then
    raise exception 'Past days are read-only.';
  end if;
  select * into c from public.checkins where rule_id = p_rule_id and day = today and user_id = uid;
  if not found then
    return;
  end if;
  if c.source <> 'manual' then
    raise exception 'Set by a session. It can''t be undone.';
  end if;
  v := private.rule_version_on(p_rule_id, today);
  if v.kind = 'time_locked' and (m < v.window_start or m > v.window_end) then
    raise exception 'Window closed.';
  end if;
  if exists (select 1 from public.settings where user_id = uid and gate_rule_id = p_rule_id)
     and exists (select 1 from public.messaging_windows where user_id = uid and day = today) then
    raise exception 'It opened the messaging window. It can''t be undone.';
  end if;
  delete from public.checkins where id = c.id;
end $$;

create or replace function public.save_rule(
  p_rule_id uuid,
  p_name text,
  p_kind text,
  p_active_days smallint[],
  p_window_start time default null,
  p_window_end time default null,
  p_session_tag text default null,
  p_session_min_minutes int default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  uid      uuid := private.require_user();
  tomorrow date := private.local_today(uid) + 1;
  rid      uuid := p_rule_id;
  nm       text := btrim(coalesce(p_name, ''));
  days     smallint[];
  old      public.rule_versions;
begin
  if char_length(nm) not between 1 and 60 then
    raise exception 'Name must be 1 to 60 characters.';
  end if;
  if p_kind not in ('time_locked', 'session', 'manual') then
    raise exception 'Unknown rule type.';
  end if;
  select coalesce(array_agg(distinct d order by d), '{}') into days from unnest(p_active_days) d;
  if cardinality(days) = 0 then
    raise exception 'Pick at least one active day.';
  end if;
  if p_kind = 'time_locked' and (p_window_start is null or p_window_end is null or p_window_start >= p_window_end) then
    raise exception 'Window start must be before window end.';
  end if;
  if p_kind = 'session' and (p_session_tag is null or p_session_min_minutes is null
                             or p_session_min_minutes not between 10 and 180) then
    raise exception 'Session rules need a tag and 10 to 180 minutes.';
  end if;

  if rid is null then
    insert into public.rules (user_id, position)
      values (uid, coalesce((select max(position) + 1 from public.rules where user_id = uid), 0))
      returning id into rid;
  elsif not exists (select 1 from public.rules where id = rid and user_id = uid) then
    raise exception 'Rule not found.';
  elsif private.in_program(uid) then
    -- Same rule, at least the same days, and a window or minimum that is no easier.
    old := private.rule_version_on(rid, tomorrow);
    if not old.archived and not (
      nm = old.name and p_kind = old.kind and days @> old.active_days
      and (p_kind <> 'time_locked' or (p_window_start >= old.window_start and p_window_end <= old.window_end))
      and (p_kind <> 'session' or (p_session_tag = old.session_tag and p_session_min_minutes >= old.session_min_minutes))
    ) then
      perform private.refuse_loosening();
    end if;
  end if;

  insert into public.rule_versions (rule_id, user_id, effective_from, name, kind, active_days,
                                    window_start, window_end, session_tag, session_min_minutes, archived)
  values (rid, uid, tomorrow, nm, p_kind, days,
          case when p_kind = 'time_locked' then p_window_start end,
          case when p_kind = 'time_locked' then p_window_end end,
          case when p_kind = 'session' then p_session_tag end,
          case when p_kind = 'session' then p_session_min_minutes end,
          false)
  on conflict (rule_id, effective_from) do update set
    name = excluded.name, kind = excluded.kind, active_days = excluded.active_days,
    window_start = excluded.window_start, window_end = excluded.window_end,
    session_tag = excluded.session_tag, session_min_minutes = excluded.session_min_minutes,
    archived = false, created_at = now();
  return rid;
end $$;

create or replace function public.archive_rule(p_rule_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid      uuid := private.require_user();
  tomorrow date := private.local_today(uid) + 1;
  v        public.rule_versions;
begin
  if private.in_program(uid) then
    perform private.refuse_loosening();
  end if;
  v := private.rule_version_on(p_rule_id, tomorrow);
  if v.rule_id is null or v.user_id <> uid then
    raise exception 'Rule not found.';
  end if;
  insert into public.rule_versions (rule_id, user_id, effective_from, name, kind, active_days,
                                    window_start, window_end, session_tag, session_min_minutes, archived)
  values (v.rule_id, uid, tomorrow, v.name, v.kind, v.active_days,
          v.window_start, v.window_end, v.session_tag, v.session_min_minutes, true)
  on conflict (rule_id, effective_from) do update set archived = true, created_at = now();
end $$;

-- During a program only a change made during it can be dropped: that change was
-- a tightening and has not started yet.
create or replace function public.discard_rule_change(p_rule_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid   uuid := private.require_user();
  today date := private.local_today(uid);
begin
  if exists (select 1 from public.rule_versions v, public.programs p
             where v.rule_id = p_rule_id and v.user_id = uid and v.effective_from > today
               and p.user_id = uid and p.status = 'running' and v.created_at < p.started_at) then
    perform private.refuse_loosening();
  end if;
  delete from public.rule_versions
    where rule_id = p_rule_id and user_id = uid and effective_from > today;
  delete from public.rules r
    where r.id = p_rule_id and r.user_id = uid
      and not exists (select 1 from public.rule_versions v where v.rule_id = r.id);
end $$;

create or replace function public.save_focus_target(p_minutes int) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid      uuid := private.require_user();
  tomorrow date := private.local_today(uid) + 1;
  cur      public.settings_versions;
begin
  if p_minutes is null or p_minutes not between 10 and 600 then
    raise exception 'Target must be 10 to 600 minutes.';
  end if;
  select * into cur from public.settings_versions
    where user_id = uid and effective_from <= tomorrow
    order by effective_from desc limit 1;
  if private.in_program(uid) and p_minutes < cur.focus_target_minutes then
    perform private.refuse_loosening();
  end if;
  insert into public.settings_versions (user_id, effective_from, focus_target_minutes, messaging_window_minutes)
  values (uid, tomorrow, p_minutes, coalesce(cur.messaging_window_minutes, 30))
  on conflict (user_id, effective_from) do update set
    focus_target_minutes = excluded.focus_target_minutes, created_at = now();
end $$;

create or replace function public.remove_device(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_user();
begin
  if private.in_program(uid) then
    perform private.refuse_loosening();
  end if;
  if exists (select 1 from public.focus_sessions
             where user_id = uid and (status = 'running' or block_until > now())) then
    raise exception 'Not while a session is blocking.';
  end if;
  update public.devices set revoked_at = now() where id = p_id and user_id = uid and revoked_at is null;
end $$;

create or replace function public.add_block_entry(p_list text, p_site text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid  uuid := private.require_user();
  site text := lower(btrim(coalesce(p_site, '')));
  h    text;
  p    text;
begin
  if p_list is null or p_list not in ('scroll', 'messaging', 'focus') then
    raise exception 'Unknown list.';
  end if;
  site := regexp_replace(site, '^[a-z]+://', '');
  site := regexp_replace(site, '^www\.', '');
  site := regexp_replace(site, '[?#].*$', '');
  h := split_part(site, '/', 1);
  p := rtrim(substr(site, char_length(h) + 1), '/');
  if h !~ '^[a-z0-9.-]+\.[a-z]{2,}$' then
    raise exception 'Enter a site like reddit.com.';
  end if;
  -- The most specific entry governs a page, so a new entry on a weaker list
  -- (scroll > messaging > sessions only) would open a hole in a stronger one.
  if private.in_program(uid) and exists (
    select 1 from public.block_entries e
    where e.user_id = uid
      and (h = e.host or right(h, char_length(e.host) + 1) = '.' || e.host)
      and (e.path = '' or p = e.path or left(p, char_length(e.path) + 1) = e.path || '/'
           or (h <> e.host and (p = '' or left(e.path, char_length(p) + 1) = p || '/')))
      and array_position(array['focus', 'messaging', 'scroll'], e.list)
        > array_position(array['focus', 'messaging', 'scroll'], p_list)
  ) then
    perform private.refuse_loosening();
  end if;
  insert into public.block_entries (user_id, list, host, path) values (uid, p_list, h, p)
    on conflict (user_id, host, path) do update set list = excluded.list;
end $$;

create or replace function public.remove_block_entry(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_user();
begin
  if private.in_program(uid) then
    perform private.refuse_loosening();
  end if;
  if exists (select 1 from public.focus_sessions
             where user_id = uid and (status = 'running' or block_until > now())) then
    raise exception 'Not while a session is blocking.';
  end if;
  delete from public.block_entries where id = p_id and user_id = uid;
end $$;

-- ---------------------------------------------------------------- slips from existing functions

create or replace function public.finish_urge(p_id uuid, p_replacement text, p_result text) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_user();
begin
  if p_result is null or p_result not in ('beat', 'gave_in') then
    raise exception 'Pick a result.';
  end if;
  update public.urges
    set replacement = left(p_replacement, 80), result = p_result, finished_at = now()
    where id = p_id and user_id = uid and result is null;
  if found and p_result = 'gave_in' then
    perform private.add_slip(uid, 'gave_in', private.local_today(uid), p_id, null);
  end if;
end $$;

create or replace function public.ext_finish_urge(p_token text, p_urge_id uuid, p_trigger text, p_replacement text, p_result text)
returns void
language plpgsql security definer set search_path = '' as $$
declare d public.devices := private.device_for(p_token);
begin
  update public.urges
    set trigger = p_trigger, replacement = left(p_replacement, 80), result = p_result, finished_at = now()
    where id = p_urge_id and user_id = d.user_id and result is null;
  if found and p_result = 'gave_in' then
    perform private.add_slip(d.user_id, 'gave_in', private.local_today(d.user_id), p_urge_id, null);
  end if;
end $$;

create or replace function public.report_blocker_off(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_user();
  s   public.focus_sessions;
begin
  select * into s from public.focus_sessions where id = p_id and user_id = uid;
  if not found or s.status <> 'running' or s.origin <> 'desktop' then
    return;
  end if;
  insert into public.blocker_events (user_id, device_id, session_id, kind)
    values (uid, s.device_id, s.id, 'no_answer');
  if private.in_program(uid) then
    perform private.add_slip(uid, 'blocker_off', private.local_today(uid), null, s.device_id);
  end if;
  if s.kind = 'ladder' then
    if now() >= s.planned_end then
      perform private.end_session(s.id, true, null, s.planned_end);
    else
      perform private.end_session(s.id, false, 'blocker_off', now());
    end if;
  end if;
end $$;

create or replace function public.ext_uninstalled(p_device_id uuid, p_key text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare d public.devices;
begin
  update public.devices set revoked_at = now()
    where id = p_device_id and uninstall_key = p_key and revoked_at is null
    returning * into d;
  if not found then
    return false;
  end if;
  insert into public.blocker_events (user_id, device_id, kind) values (d.user_id, d.id, 'uninstalled');
  if private.in_program(d.user_id) then
    perform private.add_slip(d.user_id, 'blocker_removed', private.local_today(d.user_id), null, d.id);
  end if;
  return true;
end $$;

create or replace function public.ext_state(p_token text, p_incognito boolean default null, p_version text default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  d      public.devices := private.device_for(p_token);
  today  date := private.local_today(d.user_id);
  s      public.focus_sessions;
  p      public.programs;
begin
  update public.devices
    set last_seen_at = now(), incognito = coalesce(p_incognito, incognito), version = coalesce(left(p_version, 20), version)
    where id = d.id;
  perform private.settle(d.user_id);

  p := private.running_program(d.user_id);
  -- Private windows were allowed when the program started. Turned off since.
  if p.id is not null and p_incognito is false and d.created_at < p.started_at then
    perform private.add_slip(d.user_id, 'private_off', today, null, d.id);
  end if;

  select * into s from public.focus_sessions
    where user_id = d.user_id and (status = 'running' or (status = 'failed' and block_until > now()))
    order by started_at desc limit 1;

  return jsonb_build_object(
    'now', now(),
    'device_id', d.id,
    'lists', coalesce((select jsonb_agg(jsonb_build_object('list', b.list, 'host', b.host, 'path', b.path))
                       from public.block_entries b where b.user_id = d.user_id), '[]'::jsonb),
    'replacements', coalesce((select jsonb_agg(r.label order by r.position, r.created_at)
                              from public.replacements r where r.user_id = d.user_id), '[]'::jsonb),
    'session', case when s.id is null then null else jsonb_build_object(
      'id', s.id, 'kind', s.kind, 'tag', s.tag, 'status', s.status, 'fail_reason', s.fail_reason,
      'started_at', s.started_at, 'ends_at', s.planned_end, 'block_until', s.block_until,
      'blocked_hits', s.blocked_hits) end,
    'program', case when p.id is null then null else jsonb_build_object(
      'day', today - p.start_day + 1, 'length', p.length_days, 'banked', private.banked_days(p, today),
      'window_ends_at', (select w.ends_at from public.messaging_windows w
                         where w.user_id = d.user_id and w.ends_at > now() order by w.ends_at desc limit 1)) end
  );
end $$;

-- New accounts: remember which seeded rule is the gate.
create or replace function private.seed_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  d date := (now() at time zone 'America/New_York')::date;
  r uuid;
begin
  insert into public.settings (user_id, start_day) values (new.id, d);
  insert into public.settings_versions (user_id, effective_from) values (new.id, d);

  insert into public.rules (user_id, position) values (new.id, 0) returning id into r;
  insert into public.rule_versions (rule_id, user_id, effective_from, name, kind, window_start, window_end)
    values (r, new.id, d, '5AM wake-up', 'time_locked', '04:30', '05:15');

  insert into public.rules (user_id, position) values (new.id, 1) returning id into r;
  insert into public.rule_versions (rule_id, user_id, effective_from, name, kind)
    values (r, new.id, d, 'Homework before screens', 'manual');
  update public.settings set gate_rule_id = r where user_id = new.id;

  insert into public.rules (user_id, position) values (new.id, 2) returning id into r;
  insert into public.rule_versions (rule_id, user_id, effective_from, name, kind, session_tag, session_min_minutes)
    values (r, new.id, d, 'SAT practice block', 'session', 'sat', 45);

  insert into public.rules (user_id, position) values (new.id, 3) returning id into r;
  insert into public.rule_versions (rule_id, user_id, effective_from, name, kind)
    values (r, new.id, d, 'Workout', 'manual');

  return new;
end $$;

-- ---------------------------------------------------------------- grants

revoke execute on all functions in schema private from public, anon, authenticated;

revoke execute on function
  public.start_program(int), public.end_program(), public.keep_program(), public.log_slip(),
  public.save_debrief(text, text, text, text), public.report_blocker_missing(uuid),
  public.start_messaging_window(), public.save_messaging_window(int)
  from public, anon;
grant execute on function
  public.start_program(int), public.end_program(), public.keep_program(), public.log_slip(),
  public.save_debrief(text, text, text, text), public.report_blocker_missing(uuid),
  public.start_messaging_window(), public.save_messaging_window(int)
  to authenticated;
