-- Reset: phases 2-4. Focus sessions and ladder, paired browsers and block
-- lists, urges. Same conventions as 0001: read-own RLS, writes only through
-- SECURITY DEFINER functions on the server clock.
--
-- ext_* functions are called by the browser extension with a device token
-- (not a user session), so they are granted to anon and check the token.

-- ---------------------------------------------------------------- tables

create table public.focus_sessions (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references auth.users (id) on delete cascade,
  kind             text not null check (kind in ('baseline', 'ladder')),
  tag              text not null check (tag in ('homework', 'sat', 'business', 'reading', 'other')),
  origin           text not null check (origin in ('desktop', 'phone')),
  device_id        uuid,
  rung_minutes     int,                   -- ladder rung when started; null for baseline
  planned_minutes  int,                   -- null for baseline (counts up)
  started_at       timestamptz not null default now(),
  planned_end      timestamptz,
  block_until      timestamptz,           -- blocking holds until here even after a fail
  ended_at         timestamptz,
  status           text not null default 'running' check (status in ('running', 'clean', 'failed')),
  fail_reason      text check (fail_reason in ('stopped_early', 'blocked_3', 'blocker_off')),
  blocked_hits     int not null default 0,
  day              date not null,         -- local day it started
  minutes          int                    -- minutes that count, once clean
);
create index focus_sessions_user_day_idx on public.focus_sessions (user_id, day);
create unique index focus_sessions_one_running on public.focus_sessions (user_id) where status = 'running';

create table public.ladder_state (
  user_id           uuid primary key references auth.users (id) on delete cascade,
  baseline_minutes  int not null,
  rung              int not null,
  clean_streak      int not null default 0,
  fail_streak       int not null default 0,
  updated_at        timestamptz not null default now()
);

create table public.devices (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users (id) on delete cascade,
  name           text not null,
  token_hash     text not null unique,
  uninstall_key  text not null,
  version        text,
  incognito      boolean,
  created_at     timestamptz not null default now(),
  last_seen_at   timestamptz not null default now(),
  revoked_at     timestamptz
);
create index devices_user_idx on public.devices (user_id);

create table public.pairing_codes (
  code_hash   text primary key,
  user_id     uuid not null references auth.users (id) on delete cascade,
  expires_at  timestamptz not null,
  used_at     timestamptz
);
create index pairing_codes_user_idx on public.pairing_codes (user_id);

create table public.block_entries (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  list        text not null check (list in ('scroll', 'messaging', 'focus')),
  host        text not null check (host ~ '^[a-z0-9.-]+\.[a-z]{2,}$'),
  path        text not null default '' check (path = '' or path ~ '^/[^\s?#]*$'),
  created_at  timestamptz not null default now(),
  unique (user_id, host, path)
);

create table public.replacements (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  label       text not null check (char_length(label) between 1 and 80),
  position    int not null default 0,
  created_at  timestamptz not null default now()
);
create index replacements_user_idx on public.replacements (user_id);

create table public.urges (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  created_at   timestamptz not null default now(),
  day          date not null,
  source       text not null check (source in ('button', 'blocked')),
  host         text,
  session_id   uuid references public.focus_sessions (id) on delete set null,
  device_id    uuid references public.devices (id) on delete set null,
  trigger      text check (trigger in ('bored', 'stuck', 'tired', 'avoiding', 'notification', 'habit')),
  replacement  text,
  result       text check (result in ('beat', 'gave_in')),
  finished_at  timestamptz
);
create index urges_user_day_idx on public.urges (user_id, day);
create index urges_device_idx on public.urges (device_id);
create index urges_session_idx on public.urges (session_id);

create table public.blocker_events (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  device_id   uuid references public.devices (id) on delete set null,
  session_id  uuid references public.focus_sessions (id) on delete set null,
  kind        text not null check (kind in ('no_answer', 'uninstalled')),
  created_at  timestamptz not null default now()
);
create index blocker_events_user_idx on public.blocker_events (user_id);
create index blocker_events_device_idx on public.blocker_events (device_id);
create index blocker_events_session_idx on public.blocker_events (session_id);

alter table public.checkins
  add constraint checkins_session_fk foreign key (session_id) references public.focus_sessions (id) on delete set null;
create index checkins_session_idx on public.checkins (session_id);

-- ---------------------------------------------------------------- RLS

alter table public.focus_sessions  enable row level security;
alter table public.ladder_state    enable row level security;
alter table public.devices         enable row level security;
alter table public.pairing_codes   enable row level security;
alter table public.block_entries   enable row level security;
alter table public.replacements    enable row level security;
alter table public.urges           enable row level security;
alter table public.blocker_events  enable row level security;

create policy "read own" on public.focus_sessions  for select to authenticated using (user_id = (select auth.uid()));
create policy "read own" on public.ladder_state    for select to authenticated using (user_id = (select auth.uid()));
create policy "read own" on public.devices         for select to authenticated using (user_id = (select auth.uid()));
create policy "read own" on public.pairing_codes   for select to authenticated using (user_id = (select auth.uid()));
create policy "read own" on public.block_entries   for select to authenticated using (user_id = (select auth.uid()));
create policy "read own" on public.replacements    for select to authenticated using (user_id = (select auth.uid()));
create policy "read own" on public.urges           for select to authenticated using (user_id = (select auth.uid()));
create policy "read own" on public.blocker_events  for select to authenticated using (user_id = (select auth.uid()));

revoke all on public.focus_sessions, public.ladder_state, public.devices, public.pairing_codes,
  public.block_entries, public.replacements, public.urges, public.blocker_events from anon;
revoke insert, update, delete, truncate on public.focus_sessions, public.ladder_state, public.devices,
  public.pairing_codes, public.block_entries, public.replacements, public.urges, public.blocker_events
  from authenticated;

-- ---------------------------------------------------------------- private helpers

create function private.hash(p text) returns text
language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(p, 'UTF8')), 'hex');
$$;

create function private.new_token() returns text
language sql volatile set search_path = '' as $$
  select replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
$$;

create function private.rungs() returns int[]
language sql immutable set search_path = '' as $$
  select array[10, 15, 20, 25, 30, 40, 50, 60, 75, 90];
$$;

-- Highest rung at or below p_minutes; the lowest rung if none.
create function private.rung_for(p_minutes int) returns int
language sql immutable set search_path = '' as $$
  select coalesce(max(r), 10) from unnest(private.rungs()) r where r <= p_minutes;
$$;

-- Ends a running session and applies everything that follows from it:
-- ladder move, baseline, and auto-completed session rules. Mirrors
-- web/lib/domain/ladder.ts.
create function private.end_session(p_id uuid, p_clean boolean, p_reason text, p_at timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
declare
  s     public.focus_sessions;
  mins  int;
  l     public.ladder_state;
  r     int[] := private.rungs();
  i     int;
begin
  select * into s from public.focus_sessions where id = p_id and status = 'running' for update;
  if not found then
    return;
  end if;

  if s.kind = 'baseline' then
    mins := greatest(0, floor(extract(epoch from (p_at - s.started_at)) / 60))::int;
    update public.focus_sessions
      set status = 'clean', ended_at = p_at, block_until = p_at, minutes = mins
      where id = s.id;
    insert into public.ladder_state (user_id, baseline_minutes, rung)
      values (s.user_id, mins, private.rung_for(mins))
      on conflict (user_id) do nothing;
  else
    mins := case when p_clean then s.planned_minutes end;
    update public.focus_sessions
      set status = case when p_clean then 'clean' else 'failed' end,
          fail_reason = case when p_clean then null else p_reason end,
          ended_at = p_at, minutes = mins
      where id = s.id;

    select * into l from public.ladder_state where user_id = s.user_id for update;
    i := array_position(r, l.rung);
    if p_clean then
      l.clean_streak := l.clean_streak + 1;
      l.fail_streak := 0;
      if l.clean_streak >= 3 and i < cardinality(r) then
        l.rung := r[i + 1];
        l.clean_streak := 0;
      end if;
    else
      l.fail_streak := l.fail_streak + 1;
      l.clean_streak := 0;
      if l.fail_streak >= 2 then
        l.rung := r[greatest(i - 1, 1)];
        l.fail_streak := 0;
      end if;
    end if;
    update public.ladder_state
      set rung = l.rung, clean_streak = l.clean_streak, fail_streak = l.fail_streak, updated_at = now()
      where user_id = s.user_id;
  end if;

  -- Session-linked rules complete themselves.
  if mins is not null then
    insert into public.checkins (user_id, rule_id, day, source, session_id)
    select s.user_id, v.rule_id, s.day, 'session', s.id
    from public.rules ru
    cross join lateral private.rule_version_on(ru.id, s.day) v
    where ru.user_id = s.user_id
      and v.rule_id is not null
      and v.kind = 'session' and not v.archived
      and v.session_tag = s.tag
      and v.session_min_minutes <= mins
      and extract(dow from s.day)::smallint = any (v.active_days)
    on conflict (rule_id, day) do nothing;
  end if;
end $$;

-- Closes sessions whose time is up. The server keeps time, so a closed tab
-- or a sleeping laptop does not fail a session. A forgotten baseline stops at 3h.
create function private.settle(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.focus_sessions;
begin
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

create function private.device_for(p_token text) returns public.devices
language plpgsql stable security definer set search_path = '' as $$
declare d public.devices;
begin
  select * into d from public.devices
    where token_hash = private.hash(coalesce(p_token, '')) and revoked_at is null;
  if not found then
    raise exception 'Not paired.' using errcode = '28000';
  end if;
  return d;
end $$;

create function private.seed_blocker(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.block_entries (user_id, list, host, path) values
    (p_user, 'scroll', 'instagram.com', ''),
    (p_user, 'scroll', 'tiktok.com', ''),
    (p_user, 'scroll', 'youtube.com', '/shorts'),
    (p_user, 'messaging', 'instagram.com', '/direct'),
    (p_user, 'messaging', 'discord.com', ''),
    (p_user, 'messaging', 'web.whatsapp.com', ''),
    (p_user, 'messaging', 'web.snapchat.com', ''),
    (p_user, 'focus', 'youtube.com', ''),
    (p_user, 'focus', 'youtu.be', '')
  on conflict do nothing;
  insert into public.replacements (user_id, label, position) values
    (p_user, '10 pushups', 0),
    (p_user, 'Water', 1),
    (p_user, '5-minute walk', 2),
    (p_user, 'Next smallest step of the task', 3);
end $$;

create function private.seed_blocker_trigger() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform private.seed_blocker(new.id);
  return new;
end $$;

create trigger seed_blocker
  after insert on auth.users
  for each row execute function private.seed_blocker_trigger();

-- Accounts that already exist.
select private.seed_blocker(id) from auth.users;

-- ---------------------------------------------------------------- focus sessions

create function public.settle_sessions() returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.settle(private.require_user());
end $$;

-- First session ever is the baseline (p_minutes ignored). After that, any
-- ladder length at or above the current rung. Desktop sessions need a paired
-- blocker that is answering.
create function public.start_session(p_tag text, p_minutes int, p_origin text, p_device_id uuid default null)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  uid  uuid := private.require_user();
  l    public.ladder_state;
  sid  uuid;
begin
  perform private.settle(uid);
  if exists (select 1 from public.focus_sessions where user_id = uid and status = 'running') then
    raise exception 'A session is already running.';
  end if;
  if p_tag is null or p_tag not in ('homework', 'sat', 'business', 'reading', 'other') then
    raise exception 'Pick a tag.';
  end if;
  if p_origin is null or p_origin not in ('desktop', 'phone') then
    raise exception 'Unknown device type.';
  end if;
  if p_origin = 'desktop' and not exists (
    select 1 from public.devices where id = p_device_id and user_id = uid and revoked_at is null
  ) then
    raise exception 'Blocker not answering. Turn it on before you start.';
  end if;

  select * into l from public.ladder_state where user_id = uid;
  if not found then
    insert into public.focus_sessions (user_id, kind, tag, origin, device_id, day)
      values (uid, 'baseline', p_tag, p_origin, p_device_id, private.local_today(uid))
      returning id into sid;
    return sid;
  end if;

  if p_minutes is null or not (p_minutes = any (private.rungs())) or p_minutes < l.rung then
    raise exception 'Pick % minutes or longer.', l.rung;
  end if;
  insert into public.focus_sessions (user_id, kind, tag, origin, device_id, rung_minutes, planned_minutes,
                                     planned_end, block_until, day)
    values (uid, 'ladder', p_tag, p_origin, p_device_id, l.rung, p_minutes,
            now() + make_interval(mins => p_minutes), now() + make_interval(mins => p_minutes),
            private.local_today(uid))
    returning id into sid;
  return sid;
end $$;

-- Timer reached zero.
create function public.finish_session(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_user();
  s   public.focus_sessions;
begin
  select * into s from public.focus_sessions where id = p_id and user_id = uid;
  if not found or s.status <> 'running' then
    return;
  end if;
  if s.kind = 'baseline' then
    perform private.end_session(s.id, true, null, now());
  elsif now() >= s.planned_end - interval '2 seconds' then
    perform private.end_session(s.id, true, null, s.planned_end);
  else
    raise exception 'Not finished yet.';
  end if;
end $$;

-- Stop button. Ends a baseline; fails a ladder session. Blocking still holds
-- until the planned end.
create function public.stop_session(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_user();
  s   public.focus_sessions;
begin
  select * into s from public.focus_sessions where id = p_id and user_id = uid;
  if not found or s.status <> 'running' then
    return;
  end if;
  if s.kind = 'baseline' then
    perform private.end_session(s.id, true, null, now());
  elsif now() >= s.planned_end then
    perform private.end_session(s.id, true, null, s.planned_end);
  else
    perform private.end_session(s.id, false, 'stopped_early', now());
  end if;
end $$;

-- The open timer page got no answer from the extension.
create function public.report_blocker_off(p_id uuid) returns void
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
  if s.kind = 'ladder' then
    if now() >= s.planned_end then
      perform private.end_session(s.id, true, null, s.planned_end);
    else
      perform private.end_session(s.id, false, 'blocker_off', now());
    end if;
  end if;
end $$;

-- ---------------------------------------------------------------- pairing

create function public.create_pairing_code() returns text
language plpgsql security definer set search_path = '' as $$
declare
  uid   uuid := private.require_user();
  abc   text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  bytes bytea := uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid());
  code  text := '';
begin
  -- Skip bytes 6 and 8 of each uuid: they carry fixed version bits.
  for i in 0..15 loop
    if i not in (6, 8) and char_length(code) < 8 then
      code := code || substr(abc, get_byte(bytes, i) % 32 + 1, 1);
    end if;
  end loop;
  delete from public.pairing_codes where user_id = uid;
  insert into public.pairing_codes (code_hash, user_id, expires_at)
    values (private.hash(code), uid, now() + interval '10 minutes');
  return code;
end $$;

create function public.remove_device(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_user();
begin
  if exists (select 1 from public.focus_sessions
             where user_id = uid and (status = 'running' or block_until > now())) then
    raise exception 'Not while a session is blocking.';
  end if;
  update public.devices set revoked_at = now() where id = p_id and user_id = uid and revoked_at is null;
end $$;

-- ---------------------------------------------------------------- extension API (device token)

create function public.ext_pair(p_code text, p_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  c    public.pairing_codes;
  tok  text := private.new_token();
  key  text := private.new_token();
  did  uuid;
begin
  select * into c from public.pairing_codes
    where code_hash = private.hash(upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')))
      and used_at is null and expires_at > now()
    for update;
  if not found then
    raise exception 'Code not valid. Make a new one in Settings.';
  end if;
  update public.pairing_codes set used_at = now() where code_hash = c.code_hash;
  insert into public.devices (user_id, name, token_hash, uninstall_key)
    values (c.user_id, left(coalesce(nullif(btrim(p_name), ''), 'Browser'), 40), private.hash(tok), key)
    returning id into did;
  return jsonb_build_object('token', tok, 'device_id', did, 'uninstall_key', key);
end $$;

-- Everything the extension needs to decide what to block. Also the check-in.
create function public.ext_state(p_token text, p_incognito boolean default null, p_version text default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  d   public.devices := private.device_for(p_token);
  s   public.focus_sessions;
begin
  update public.devices
    set last_seen_at = now(), incognito = coalesce(p_incognito, incognito), version = coalesce(left(p_version, 20), version)
    where id = d.id;
  perform private.settle(d.user_id);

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
      'blocked_hits', s.blocked_hits) end
  );
end $$;

-- A blocked page was opened. Repeat hits on the same host within 20 s count
-- once. The third hit fails a running ladder session.
create function public.ext_report_block(p_token text, p_url text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  d     public.devices := private.device_for(p_token);
  h     text := lower(substring(coalesce(p_url, '') from '^[a-zA-Z]+://(?:www\.)?([^/:?#]+)'));
  s     public.focus_sessions;
  u     uuid;
  hits  int;
begin
  perform private.settle(d.user_id);
  select * into s from public.focus_sessions where user_id = d.user_id and status = 'running' for update;

  select id into u from public.urges
    where device_id = d.id and source = 'blocked' and host is not distinct from h
      and created_at > now() - interval '20 seconds'
    order by created_at desc limit 1;
  if u is not null then
    return jsonb_build_object('urge_id', u, 'hits', coalesce(s.blocked_hits, 0), 'repeat', true, 'failed', false);
  end if;

  insert into public.urges (user_id, day, source, host, session_id, device_id)
    values (d.user_id, private.local_today(d.user_id), 'blocked', h, s.id, d.id)
    returning id into u;

  if s.id is null then
    return jsonb_build_object('urge_id', u, 'hits', 0, 'repeat', false, 'failed', false);
  end if;
  hits := s.blocked_hits + 1;
  update public.focus_sessions set blocked_hits = hits where id = s.id;
  if s.kind = 'ladder' and hits >= 3 then
    perform private.end_session(s.id, false, 'blocked_3', now());
    return jsonb_build_object('urge_id', u, 'hits', hits, 'repeat', false, 'failed', true);
  end if;
  return jsonb_build_object('urge_id', u, 'hits', hits, 'repeat', false, 'failed', false);
end $$;

create function public.ext_finish_urge(p_token text, p_urge_id uuid, p_trigger text, p_replacement text, p_result text)
returns void
language plpgsql security definer set search_path = '' as $$
declare d public.devices := private.device_for(p_token);
begin
  update public.urges
    set trigger = p_trigger, replacement = left(p_replacement, 80), result = p_result, finished_at = now()
    where id = p_urge_id and user_id = d.user_id and result is null;
end $$;

-- Uninstall URL. The key is separate from the token and only does this.
create function public.ext_uninstalled(p_device_id uuid, p_key text) returns boolean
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
  return true;
end $$;

-- ---------------------------------------------------------------- urges

create function public.start_urge(p_trigger text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_user();
  u   uuid;
begin
  insert into public.urges (user_id, day, source, trigger)
    values (uid, private.local_today(uid), 'button', p_trigger)
    returning id into u;
  return u;
end $$;

create function public.finish_urge(p_id uuid, p_replacement text, p_result text) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_user();
begin
  if p_result is null or p_result not in ('beat', 'gave_in') then
    raise exception 'Pick a result.';
  end if;
  update public.urges
    set replacement = left(p_replacement, 80), result = p_result, finished_at = now()
    where id = p_id and user_id = uid and result is null;
end $$;

-- ---------------------------------------------------------------- lists

create function public.add_replacement(p_label text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := private.require_user();
  l   text := btrim(coalesce(p_label, ''));
begin
  if char_length(l) not between 1 and 80 then
    raise exception 'Keep it to 1 to 80 characters.';
  end if;
  insert into public.replacements (user_id, label, position)
    values (uid, l, coalesce((select max(position) + 1 from public.replacements where user_id = uid), 0));
end $$;

create function public.remove_replacement(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_user();
begin
  if (select count(*) from public.replacements where user_id = uid) <= 1 then
    raise exception 'Keep at least one.';
  end if;
  delete from public.replacements where id = p_id and user_id = uid;
end $$;

-- p_site is what you'd type: "reddit.com", "https://www.reddit.com/r/all".
create function public.add_block_entry(p_list text, p_site text) returns void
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
  insert into public.block_entries (user_id, list, host, path) values (uid, p_list, h, p)
    on conflict (user_id, host, path) do update set list = excluded.list;
end $$;

create function public.remove_block_entry(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := private.require_user();
begin
  if exists (select 1 from public.focus_sessions
             where user_id = uid and (status = 'running' or block_until > now())) then
    raise exception 'Not while a session is blocking.';
  end if;
  delete from public.block_entries where id = p_id and user_id = uid;
end $$;

-- ---------------------------------------------------------------- grants

revoke execute on all functions in schema private from public, anon, authenticated;

revoke execute on function
  public.settle_sessions(), public.start_session(text, int, text, uuid), public.finish_session(uuid),
  public.stop_session(uuid), public.report_blocker_off(uuid), public.create_pairing_code(),
  public.remove_device(uuid), public.start_urge(text), public.finish_urge(uuid, text, text),
  public.add_replacement(text), public.remove_replacement(uuid),
  public.add_block_entry(text, text), public.remove_block_entry(uuid)
  from public, anon;
grant execute on function
  public.settle_sessions(), public.start_session(text, int, text, uuid), public.finish_session(uuid),
  public.stop_session(uuid), public.report_blocker_off(uuid), public.create_pairing_code(),
  public.remove_device(uuid), public.start_urge(text), public.finish_urge(uuid, text, text),
  public.add_replacement(text), public.remove_replacement(uuid),
  public.add_block_entry(text, text), public.remove_block_entry(uuid)
  to authenticated;

revoke execute on function
  public.ext_pair(text, text), public.ext_state(text, boolean, text), public.ext_report_block(text, text),
  public.ext_finish_urge(text, uuid, text, text, text), public.ext_uninstalled(uuid, text)
  from public;
grant execute on function
  public.ext_pair(text, text), public.ext_state(text, boolean, text), public.ext_report_block(text, text),
  public.ext_finish_urge(text, uuid, text, text, text), public.ext_uninstalled(uuid, text)
  to anon, authenticated;
