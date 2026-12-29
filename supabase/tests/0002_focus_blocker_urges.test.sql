-- Tests for 0002. Runs after 0001 tests in the same database, with its own user.
set client_min_messages = warning;

create or replace function pg_temp.expect_error(p_sql text, p_pattern text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'Expected error matching "%" from: %', p_pattern, p_sql;
exception when others then
  if sqlerrm like 'Expected error matching%' then raise; end if;
  if sqlerrm !~* p_pattern then
    raise exception 'Wrong error for %: got "%", wanted /%/', p_sql, sqlerrm, p_pattern;
  end if;
end $$;
grant execute on function pg_temp.expect_error(text, text) to anon, authenticated;

alter table auth.users disable trigger enforce_single_user;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000a1', 'p2@example.com');
alter table auth.users enable trigger enforce_single_user;

-- shift a session into the past (postgres only)
create function pg_temp.rewind(p_id uuid, p_by interval) returns void language sql as $$
  update public.focus_sessions set started_at = started_at - p_by, planned_end = planned_end - p_by,
    block_until = block_until - p_by where id = p_id $$;

create function pg_temp.me() returns uuid language sql as $$ select '00000000-0000-0000-0000-0000000000a1'::uuid $$;
grant execute on function pg_temp.me() to anon, authenticated;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);

do $$ begin
  assert (select count(*) from public.block_entries where user_id = pg_temp.me()) = 9, 'seeded block lists';
  assert (select count(*) from public.replacements where user_id = pg_temp.me()) = 4, 'seeded replacements';
end $$;

-- access ------------------------------------------------------------------
set role authenticated;
do $$ begin
  perform pg_temp.expect_error($q$insert into public.urges (user_id, day, source) values (auth.uid(), current_date, 'button')$q$, 'permission denied');
  perform pg_temp.expect_error($q$update public.ladder_state set rung = 90$q$, 'permission denied');
  perform pg_temp.expect_error($q$select private.end_session(gen_random_uuid(), true, null, now())$q$, 'permission denied');
end $$;
set role anon;
do $$ begin
  perform pg_temp.expect_error($q$select * from public.devices$q$, 'permission denied');
  perform pg_temp.expect_error($q$select public.start_session('sat', 10, 'phone')$q$, 'permission denied');
  perform pg_temp.expect_error($q$select public.ext_state('nope')$q$, 'Not paired');
end $$;
reset role;

-- baseline ----------------------------------------------------------------
do $$
declare s uuid; l public.ladder_state;
begin
  perform pg_temp.expect_error($q$select public.start_session('sat', 10, 'desktop')$q$, 'Blocker not answering');
  s := public.start_session('reading', null, 'phone');
  assert (select kind from public.focus_sessions where id = s) = 'baseline', 'first session is the baseline';
  perform pg_temp.expect_error($q$select public.start_session('sat', 10, 'phone')$q$, 'already running');
  update public.focus_sessions set started_at = now() - interval '17 minutes 40 seconds' where id = s;
  perform public.stop_session(s);
  select * into l from public.ladder_state where user_id = pg_temp.me();
  assert l.baseline_minutes = 17, 'baseline 17 min, got ' || l.baseline_minutes;
  assert l.rung = 15, 'starts at rung 15';
  assert (select status from public.focus_sessions where id = s) = 'clean', 'stopping a baseline is not a fail';
end $$;

-- ladder ------------------------------------------------------------------
do $$
declare s uuid; l public.ladder_state;
begin
  perform pg_temp.expect_error($q$select public.start_session('sat', 10, 'phone')$q$, 'Pick 15 minutes or longer');
  perform pg_temp.expect_error($q$select public.start_session('sat', 17, 'phone')$q$, 'Pick 15 minutes or longer');

  -- cannot finish early
  s := public.start_session('sat', 15, 'phone');
  perform pg_temp.expect_error(format($q$select public.finish_session(%L)$q$, s), 'Not finished yet');
  -- closed tab: server settles it as clean at the planned end
  perform pg_temp.rewind(s, interval '40 minutes');
  perform public.settle_sessions();
  assert (select status from public.focus_sessions where id = s) = 'clean', 'settled clean';
  assert (select ended_at = planned_end from public.focus_sessions where id = s), 'ends at planned end';

  -- a longer session counts as a clean rep at the rung; third one moves up
  s := public.start_session('sat', 50, 'phone'); perform pg_temp.rewind(s, interval '50 minutes'); perform public.finish_session(s);
  s := public.start_session('homework', 15, 'phone'); perform pg_temp.rewind(s, interval '15 minutes'); perform public.finish_session(s);
  select * into l from public.ladder_state where user_id = pg_temp.me();
  assert l.rung = 20 and l.clean_streak = 0, '3 clean in a row moves up to 20';

  -- one fail breaks the streak, two in a row move down
  s := public.start_session('sat', 20, 'phone'); perform public.stop_session(s);
  assert (select fail_reason from public.focus_sessions where id = s) = 'stopped_early', 'stop fails it';
  assert (select block_until > now() + interval '19 minutes' from public.focus_sessions where id = s), 'blocking holds after a fail';
  s := public.start_session('sat', 20, 'phone'); perform public.stop_session(s);
  select * into l from public.ladder_state where user_id = pg_temp.me();
  assert l.rung = 15 and l.fail_streak = 0, '2 fails in a row moves down to 15';
end $$;

-- SAT rule completed itself from the 50-minute SAT session, not the 15 --------
do $$
declare c public.checkins;
begin
  select ch.* into c from public.checkins ch
    join public.rule_versions v on v.rule_id = ch.rule_id and v.user_id = pg_temp.me() and v.kind = 'session';
  assert c.id is not null and c.source = 'session', 'SAT rule auto-completed';
  assert (select planned_minutes from public.focus_sessions where id = c.session_id) = 50, 'by the 50-minute session';
end $$;

-- pairing -----------------------------------------------------------------
create temp table t_dev (j jsonb);
grant all on t_dev to anon, authenticated;
do $$
declare code text; j jsonb;
begin
  code := public.create_pairing_code();
  assert code ~ '^[A-HJ-NP-Z2-9]{8}$', 'code format: ' || code;
  perform pg_temp.expect_error($q$select public.ext_pair('AAAAAAAA', 'x')$q$, 'Code not valid');
  j := public.ext_pair(lower(substr(code, 1, 4)) || '-' || substr(code, 5), 'Chrome');
  insert into t_dev values (j);
  perform pg_temp.expect_error(format($q$select public.ext_pair(%L, 'x')$q$, code), 'Code not valid');
  -- expired
  code := public.create_pairing_code();
  update public.pairing_codes set expires_at = now() - interval '1 second' where used_at is null;
  perform pg_temp.expect_error(format($q$select public.ext_pair(%L, 'x')$q$, code), 'Code not valid');
  assert not exists (select 1 from public.devices where token_hash = j->>'token'), 'token stored hashed';
end $$;

-- blocked hits, as the extension (anon + token) -------------------------------
do $$
declare
  t text := (select j->>'token' from t_dev);
  d uuid := (select (j->>'device_id')::uuid from t_dev);
  s uuid; st jsonb; r jsonb;
begin
  -- clear the still-blocking failed sessions from above
  update public.focus_sessions set block_until = now() - interval '1 second' where status = 'failed';
  set local role anon;
  st := public.ext_state(t, true, '1.0.0');
  assert st->'session' = 'null'::jsonb, 'nothing running';
  assert jsonb_array_length(st->'lists') = 9, 'lists synced';
  reset role;

  s := public.start_session('sat', 15, 'desktop', d);
  set local role anon;
  st := public.ext_state(t);
  assert st->'session'->>'status' = 'running', 'session visible to the extension';

  r := public.ext_report_block(t, 'https://www.instagram.com/reels/abc');
  assert (r->>'hits')::int = 1, 'hit 1';
  r := public.ext_report_block(t, 'https://www.instagram.com/');
  assert (r->>'repeat')::boolean and (r->>'hits')::int = 1, 'same site within 20 s counts once';
  r := public.ext_report_block(t, 'https://www.tiktok.com/foryou');
  assert (r->>'hits')::int = 2, 'hit 2';
  r := public.ext_report_block(t, 'https://discord.com/channels/@me');
  assert (r->>'failed')::boolean, 'third hit fails the session';
  st := public.ext_state(t);
  assert st->'session'->>'status' = 'failed', 'still blocking after the fail';

  -- finish the flow on the block page
  perform public.ext_finish_urge(t, (r->>'urge_id')::uuid, 'bored', 'Water', 'beat');
  reset role;
  assert (select fail_reason from public.focus_sessions where id = s) = 'blocked_3', 'fail reason';
  assert (select result from public.urges where id = (r->>'urge_id')::uuid) = 'beat', 'urge result logged';
  assert (select count(*) from public.urges where user_id = pg_temp.me() and session_id = s) = 3, 'three urges logged';

  perform pg_temp.expect_error(format($q$select public.remove_device(%L)$q$, d), 'Not while a session is blocking');
  update public.focus_sessions set block_until = now() - interval '1 second' where id = s;

  -- blocker stops answering
  s := public.start_session('sat', 15, 'desktop', d);
  perform public.report_blocker_off(s);
  assert (select fail_reason from public.focus_sessions where id = s) = 'blocker_off', 'blocker off fails it';
  update public.focus_sessions set block_until = now() - interval '1 second' where id = s;

  -- uninstall
  set local role anon;
  assert not public.ext_uninstalled(d, 'wrong'), 'wrong key ignored';
  assert public.ext_uninstalled(d, (select j->>'uninstall_key' from t_dev)), 'uninstall logged';
  perform pg_temp.expect_error(format($q$select public.ext_state(%L)$q$, t), 'Not paired');
  reset role;
  perform pg_temp.expect_error(format($q$select public.start_session('sat', 15, 'desktop', %L)$q$, d), 'Blocker not answering');
end $$;

-- urge button and lists --------------------------------------------------------
do $$
declare u uuid; n int;
begin
  u := public.start_urge('tired');
  perform pg_temp.expect_error(format($q$select public.finish_urge(%L, 'Water', 'maybe')$q$, u), 'Pick a result');
  perform public.finish_urge(u, 'Water', 'gave_in');
  perform public.finish_urge(u, 'Water', 'beat');
  assert (select result from public.urges where id = u) = 'gave_in', 'result cannot be changed after';

  perform public.add_block_entry('scroll', 'https://www.Reddit.com/r/all/?x=1');
  assert exists (select 1 from public.block_entries where user_id = pg_temp.me() and host = 'reddit.com' and path = '/r/all'), 'normalised';
  perform pg_temp.expect_error($q$select public.add_block_entry('scroll', 'not a site')$q$, 'Enter a site');
  perform public.add_replacement('  Stretch ');
  assert exists (select 1 from public.replacements where user_id = pg_temp.me() and label = 'Stretch'), 'trimmed';
end $$;

\echo 0002_focus_blocker_urges ok
