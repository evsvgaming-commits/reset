-- Tests for 0001_core. Each block raises on failure.
\set QUIET on
set client_min_messages = warning;

create function pg_temp.expect_error(p_sql text, p_pattern text) returns void language plpgsql as $$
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

create function pg_temp.as_user(p_uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_uid::text, ''), false);
  execute format('set role %I', case when p_uid is null then 'anon' else 'authenticated' end);
end $$;

-- sign-up lock ------------------------------------------------------------
do $$ begin
  assert public.signup_open(), 'signup should be open with no users';
end $$;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000001', 'me@example.com');
do $$ begin
  assert not public.signup_open(), 'signup should close after the first user';
  perform pg_temp.expect_error($q$insert into auth.users (email) values ('x@example.com')$q$, 'Sign-ups are closed');
end $$;

-- seed --------------------------------------------------------------------
do $$
declare today date := (now() at time zone 'America/New_York')::date;
begin
  assert (select count(*) from public.rules) = 4, 'four seeded rules';
  assert (select count(*) from public.rule_versions where effective_from = today) = 4, 'seeded versions effective today';
  assert (select focus_target_minutes from public.settings_versions) = 90, 'default focus target 90';
  assert (select start_day from public.settings) = today, 'start_day is today';
end $$;

-- helper: rule id by name
create function pg_temp.rule(p_name text) returns uuid language sql as $$
  select rule_id from public.rule_versions where name = p_name limit 1 $$;
grant execute on function pg_temp.rule(text) to anon, authenticated;

-- anon can do nothing ------------------------------------------------------
select pg_temp.as_user(null);
do $$ begin
  assert (select count(*) from public.rules) = 0, 'anon sees no rules';
  perform pg_temp.expect_error(
    format($q$select public.check_rule(%L, current_date)$q$, '00000000-0000-0000-0000-000000000000'),
    'permission denied');
end $$;
reset role;

-- the user ----------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-000000000001');
do $$
declare
  today date := (now() at time zone 'America/New_York')::date;
  workout uuid := pg_temp.rule('Workout');
  sat uuid := pg_temp.rule('SAT practice block');
begin
  assert (select count(*) from public.rules) = 4, 'user reads own rules';

  -- direct writes are refused
  perform pg_temp.expect_error(
    format($q$insert into public.checkins (user_id, rule_id, day, source) values (auth.uid(), %L, %L, 'manual')$q$, workout, today),
    'permission denied');
  perform pg_temp.expect_error($q$update public.rule_versions set name = 'x'$q$, 'permission denied');
  perform pg_temp.expect_error($q$delete from public.settings$q$, 'permission denied');

  -- no backfilling
  perform pg_temp.expect_error(format($q$select public.check_rule(%L, %L)$q$, workout, today - 1), 'Past days are read-only');
  perform pg_temp.expect_error(format($q$select public.check_rule(%L, %L)$q$, workout, today + 1), 'Past days are read-only');

  -- manual works today, idempotent, undoable
  perform public.check_rule(workout, today);
  perform public.check_rule(workout, today);
  assert (select count(*) from public.checkins where rule_id = workout and day = today) = 1, 'one checkin';
  perform public.uncheck_rule(workout, today);
  assert (select count(*) from public.checkins where rule_id = workout) = 0, 'unchecked';
  perform public.check_rule(workout, today);

  -- session-linked can't be checked by hand
  perform pg_temp.expect_error(format($q$select public.check_rule(%L, %L)$q$, sat, today), 'can''t be checked by hand');
end $$;
reset role;

-- time-locked window: move today's window around the current local time ----
do $$
declare
  m time := date_trunc('minute', now() at time zone 'America/New_York')::time;
  wake uuid := pg_temp.rule('5AM wake-up');
  today date := (now() at time zone 'America/New_York')::date;
begin
  if m < '00:05' or m > '23:50' then
    raise notice 'Skipping window tests near midnight';
    return;
  end if;
  -- window already closed
  update public.rule_versions set window_start = m - interval '4 minutes', window_end = m - interval '1 minute'
    where rule_id = wake;
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', false);
  set local role authenticated;
  perform pg_temp.expect_error(format($q$select public.check_rule(%L, %L)$q$, wake, today), 'Window closed at .*Missed');
  reset role;
  -- window not yet open
  update public.rule_versions set window_start = m + interval '2 minutes', window_end = m + interval '5 minutes'
    where rule_id = wake;
  set local role authenticated;
  perform pg_temp.expect_error(format($q$select public.check_rule(%L, %L)$q$, wake, today), 'Window opens at');
  reset role;
  -- inside the window (end is inclusive to the minute)
  update public.rule_versions set window_start = m - interval '2 minutes', window_end = m
    where rule_id = wake;
  set local role authenticated;
  perform public.check_rule(wake, today);
  reset role;
  assert (select count(*) from public.checkins where rule_id = wake) = 1, 'checked in window';
end $$;

-- edits take effect tomorrow -----------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-000000000001');
do $$
declare
  today date := (now() at time zone 'America/New_York')::date;
  workout uuid := pg_temp.rule('Workout');
  newr uuid;
begin
  perform public.save_rule(workout, 'Workout 45', 'manual', '{1,2,3,4,5}');
  assert (select name from public.rule_versions where rule_id = workout and effective_from = today) = 'Workout',
    'today unchanged';
  assert (select name from public.rule_versions where rule_id = workout and effective_from = today + 1) = 'Workout 45',
    'tomorrow edited';
  -- second edit the same day overwrites tomorrow's version
  perform public.save_rule(workout, 'Workout 60', 'manual', '{1,2,3,4,5,5}');
  assert (select count(*) from public.rule_versions where rule_id = workout) = 2, 'still two versions';
  assert (select active_days from public.rule_versions where rule_id = workout and effective_from = today + 1) = '{1,2,3,4,5}',
    'days deduplicated';
  -- discard drops the scheduled change
  perform public.discard_rule_change(workout);
  assert (select count(*) from public.rule_versions where rule_id = workout) = 1, 'change discarded';

  -- new rule starts tomorrow; discarding it deletes it
  newr := public.save_rule(null, 'Read 20 pages', 'manual', '{0,1,2,3,4,5,6}');
  assert (select effective_from from public.rule_versions where rule_id = newr) = today + 1, 'new rule tomorrow';
  perform pg_temp.expect_error(format($q$select public.check_rule(%L, %L)$q$, newr, today), 'not active today');
  perform public.discard_rule_change(newr);
  assert not exists (select 1 from public.rules where id = newr), 'unstarted rule deleted';

  -- archive from tomorrow
  perform public.archive_rule(workout);
  assert (select archived from public.rule_versions where rule_id = workout and effective_from = today + 1), 'archived tomorrow';
  assert not (select archived from public.rule_versions where rule_id = workout and effective_from = today), 'active today';

  -- validation
  perform pg_temp.expect_error($q$select public.save_rule(null, '  ', 'manual', '{1}')$q$, 'Name must be');
  perform pg_temp.expect_error($q$select public.save_rule(null, 'x', 'manual', '{}')$q$, 'at least one active day');
  perform pg_temp.expect_error($q$select public.save_rule(null, 'x', 'time_locked', '{1}', '05:15', '04:30')$q$, 'Window start');
  perform pg_temp.expect_error($q$select public.save_rule(null, 'x', 'session', '{1}', null, null, 'sat', 5)$q$, 'Session rules');

  -- focus target
  perform public.save_focus_target(120);
  assert (select focus_target_minutes from public.settings_versions where effective_from = today) = 90, 'target today unchanged';
  assert (select focus_target_minutes from public.settings_versions where effective_from = today + 1) = 120, 'target tomorrow';
  perform pg_temp.expect_error($q$select public.save_focus_target(5)$q$, 'Target must be');
end $$;
reset role;

-- another user's rows are invisible and untouchable --------------------------
do $$ begin
  alter table auth.users disable trigger enforce_single_user;
  insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000002', 'other@example.com');
  alter table auth.users enable trigger enforce_single_user;
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-000000000002');
do $$
declare today date := (now() at time zone 'America/New_York')::date;
begin
  assert (select count(*) from public.rules) = 4, 'other user sees only own 4 rules';
  perform pg_temp.expect_error(
    format($q$select public.check_rule(%L, %L)$q$,
      (select rule_id from public.rule_versions where false), today), 'not active today');
end $$;
reset role;
do $$
declare
  today date := (now() at time zone 'America/New_York')::date;
  mine uuid := (select r.id from public.rules r join public.rule_versions v on v.rule_id = r.id
                where r.user_id = '00000000-0000-0000-0000-000000000001' and v.name = 'Homework before screens');
begin
  perform set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000002', false);
  set local role authenticated;
  perform pg_temp.expect_error(format($q$select public.check_rule(%L, %L)$q$, mine, today), 'not active today');
  perform pg_temp.expect_error(format($q$select public.save_rule(%L, 'hijack', 'manual', '{1}')$q$, mine), 'Rule not found');
  reset role;
end $$;

\echo 0001_core ok
