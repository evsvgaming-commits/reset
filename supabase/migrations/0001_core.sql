-- Reset: phase 1 schema. Settings, non-negotiable rules (versioned), check-ins.
--
-- Conventions
--   * Every table has user_id and RLS. Policies allow SELECT of your own rows only.
--   * All writes go through SECURITY DEFINER functions below, which use the
--     server clock in the user's timezone. The browser cannot insert, update
--     or delete rows directly, so no backfilling and no clock tricks.
--   * A "day" is a local calendar date in settings.timezone (America/New_York).
--   * Edits to rules and settings create a version effective tomorrow.

create schema if not exists private;
revoke all on schema private from public;

-- ---------------------------------------------------------------- tables

create table public.settings (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  timezone    text not null default 'America/New_York',
  start_day   date not null,
  created_at  timestamptz not null default now()
);

create table public.settings_versions (
  user_id                   uuid not null references auth.users (id) on delete cascade,
  effective_from            date not null,
  focus_target_minutes      int  not null default 90 check (focus_target_minutes between 10 and 600),
  messaging_window_minutes  int  not null default 30 check (messaging_window_minutes between 5 and 240),
  created_at                timestamptz not null default now(),
  primary key (user_id, effective_from)
);

create table public.rules (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  position    int  not null default 0,
  created_at  timestamptz not null default now()
);
create index rules_user_idx on public.rules (user_id);

create table public.rule_versions (
  rule_id              uuid not null references public.rules (id) on delete cascade,
  user_id              uuid not null references auth.users (id) on delete cascade,
  effective_from       date not null,
  name                 text not null check (char_length(name) between 1 and 60),
  kind                 text not null check (kind in ('time_locked', 'session', 'manual')),
  active_days          smallint[] not null default '{0,1,2,3,4,5,6}'
                         check (cardinality(active_days) >= 1 and active_days <@ '{0,1,2,3,4,5,6}'::smallint[]),
  window_start         time,
  window_end           time,
  session_tag          text check (session_tag in ('homework', 'sat', 'business', 'reading', 'other')),
  session_min_minutes  int  check (session_min_minutes between 10 and 180),
  archived             boolean not null default false,
  created_at           timestamptz not null default now(),
  primary key (rule_id, effective_from),
  constraint time_locked_window check (
    kind <> 'time_locked' or (window_start is not null and window_end is not null and window_start < window_end)),
  constraint session_fields check (
    kind <> 'session' or (session_tag is not null and session_min_minutes is not null))
);
create index rule_versions_user_idx on public.rule_versions (user_id);

create table public.checkins (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  rule_id     uuid not null references public.rules (id) on delete cascade,
  day         date not null,
  checked_at  timestamptz not null default now(),
  source      text not null check (source in ('manual', 'session')),
  session_id  uuid,
  unique (rule_id, day)
);
create index checkins_user_day_idx on public.checkins (user_id, day);

-- ---------------------------------------------------------------- RLS: read own rows only

alter table public.settings          enable row level security;
alter table public.settings_versions enable row level security;
alter table public.rules             enable row level security;
alter table public.rule_versions     enable row level security;
alter table public.checkins          enable row level security;

create policy "read own" on public.settings          for select to authenticated using (user_id = (select auth.uid()));
create policy "read own" on public.settings_versions for select to authenticated using (user_id = (select auth.uid()));
create policy "read own" on public.rules             for select to authenticated using (user_id = (select auth.uid()));
create policy "read own" on public.rule_versions     for select to authenticated using (user_id = (select auth.uid()));
create policy "read own" on public.checkins          for select to authenticated using (user_id = (select auth.uid()));

revoke insert, update, delete, truncate on public.settings, public.settings_versions, public.rules,
  public.rule_versions, public.checkins from anon, authenticated;

-- ---------------------------------------------------------------- private helpers

create function private.require_user() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'Not signed in.' using errcode = '28000';
  end if;
  return uid;
end $$;

create function private.user_tz(p_user uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select timezone from public.settings where user_id = p_user), 'America/New_York');
$$;

-- Local wall-clock timestamp for the user, from the server clock.
create function private.local_now(p_user uuid) returns timestamp
language sql stable security definer set search_path = '' as $$
  select now() at time zone private.user_tz(p_user);
$$;

create function private.local_today(p_user uuid) returns date
language sql stable security definer set search_path = '' as $$
  select private.local_now(p_user)::date;
$$;

-- The version of a rule in effect on a day.
create function private.rule_version_on(p_rule uuid, p_day date) returns public.rule_versions
language sql stable security definer set search_path = '' as $$
  select * from public.rule_versions
  where rule_id = p_rule and effective_from <= p_day
  order by effective_from desc limit 1;
$$;

-- ---------------------------------------------------------------- sign-up lock and seed

-- Only one account may ever exist.
create function private.enforce_single_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from auth.users) then
    raise exception 'Sign-ups are closed.';
  end if;
  return new;
end $$;

create trigger enforce_single_user
  before insert on auth.users
  for each row execute function private.enforce_single_user();

create function private.seed_new_user() returns trigger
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

  insert into public.rules (user_id, position) values (new.id, 2) returning id into r;
  insert into public.rule_versions (rule_id, user_id, effective_from, name, kind, session_tag, session_min_minutes)
    values (r, new.id, d, 'SAT practice block', 'session', 'sat', 45);

  insert into public.rules (user_id, position) values (new.id, 3) returning id into r;
  insert into public.rule_versions (rule_id, user_id, effective_from, name, kind)
    values (r, new.id, d, 'Workout', 'manual');

  return new;
end $$;

create trigger seed_new_user
  after insert on auth.users
  for each row execute function private.seed_new_user();

-- ---------------------------------------------------------------- public API

-- Whether the one account can still be created. Callable before login.
create function public.signup_open() returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from auth.users);
$$;

-- Check a manual or time-locked rule for today.
create function public.check_rule(p_rule_id uuid, p_day date) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid   uuid := private.require_user();
  lnow  timestamp := private.local_now(uid);
  today date := lnow::date;
  m     time := date_trunc('minute', lnow)::time;
  v     public.rule_versions;
begin
  if p_day is distinct from today then
    raise exception 'Past days are read-only.';
  end if;
  v := private.rule_version_on(p_rule_id, today);
  if v.rule_id is null or v.user_id <> uid or v.archived
     or not (extract(dow from today)::smallint = any (v.active_days)) then
    raise exception 'Rule is not active today.';
  end if;
  if v.kind = 'session' then
    raise exception 'This rule completes on a clean session. It can''t be checked by hand.';
  end if;
  if v.kind = 'time_locked' then
    if m < v.window_start then
      raise exception 'Window opens at %.', to_char(v.window_start, 'HH24:MI');
    end if;
    if m > v.window_end then
      raise exception 'Window closed at %. Missed.', to_char(v.window_end, 'HH24:MI');
    end if;
  end if;
  insert into public.checkins (user_id, rule_id, day, source)
    values (uid, p_rule_id, today, 'manual')
    on conflict (rule_id, day) do nothing;
end $$;

-- Undo a manual check made today, while the rule is still checkable.
create function public.uncheck_rule(p_rule_id uuid, p_day date) returns void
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
  delete from public.checkins where id = c.id;
end $$;

-- Create (p_rule_id null) or edit a rule. Takes effect tomorrow.
create function public.save_rule(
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

-- Remove a rule from tomorrow on. History stays.
create function public.archive_rule(p_rule_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid      uuid := private.require_user();
  tomorrow date := private.local_today(uid) + 1;
  v        public.rule_versions;
begin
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

-- Drop a change scheduled for tomorrow. A rule that only existed as a
-- scheduled change is deleted.
create function public.discard_rule_change(p_rule_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid   uuid := private.require_user();
  today date := private.local_today(uid);
begin
  delete from public.rule_versions
    where rule_id = p_rule_id and user_id = uid and effective_from > today;
  delete from public.rules r
    where r.id = p_rule_id and r.user_id = uid
      and not exists (select 1 from public.rule_versions v where v.rule_id = r.id);
end $$;

-- Daily focus target, effective tomorrow.
create function public.save_focus_target(p_minutes int) returns void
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
  insert into public.settings_versions (user_id, effective_from, focus_target_minutes, messaging_window_minutes)
  values (uid, tomorrow, p_minutes, coalesce(cur.messaging_window_minutes, 30))
  on conflict (user_id, effective_from) do update set
    focus_target_minutes = excluded.focus_target_minutes, created_at = now();
end $$;

-- ---------------------------------------------------------------- grants

revoke execute on all functions in schema private from public, anon, authenticated;

revoke execute on function public.check_rule(uuid, date) from public, anon;
revoke execute on function public.uncheck_rule(uuid, date) from public, anon;
revoke execute on function public.save_rule(uuid, text, text, smallint[], time, time, text, int) from public, anon;
revoke execute on function public.archive_rule(uuid) from public, anon;
revoke execute on function public.discard_rule_change(uuid) from public, anon;
revoke execute on function public.save_focus_target(int) from public, anon;

grant execute on function public.check_rule(uuid, date) to authenticated;
grant execute on function public.uncheck_rule(uuid, date) to authenticated;
grant execute on function public.save_rule(uuid, text, text, smallint[], time, time, text, int) to authenticated;
grant execute on function public.archive_rule(uuid) to authenticated;
grant execute on function public.discard_rule_change(uuid) to authenticated;
grant execute on function public.save_focus_target(int) to authenticated;
grant execute on function public.signup_open() to anon, authenticated;
