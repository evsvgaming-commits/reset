-- Tests for 0003, with their own user.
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

alter table auth.users disable trigger enforce_single_user;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000b1', 'p5@example.com');
alter table auth.users enable trigger enforce_single_user;
create or replace function pg_temp.me() returns uuid language sql as $$ select '00000000-0000-0000-0000-0000000000b1'::uuid $$;
create function pg_temp.today() returns date language sql as $$ select private.local_today(pg_temp.me()) $$;
create function pg_temp.rid(p text) returns uuid language sql as $$
  select rule_id from public.rule_versions where user_id = pg_temp.me() and name = p limit 1 $$;
create function pg_temp.prog() returns public.programs language sql as $$
  select * from public.programs where user_id = pg_temp.me() order by started_at desc limit 1 $$;
create function pg_temp.open_slips() returns bigint language sql as $$
  select count(*) from public.slips where user_id = pg_temp.me() and debriefed_at is null $$;
create function pg_temp.debrief() returns void language sql as $$
  select public.save_debrief('Opened it', 'bored', 'I am bored', 'I walk') $$;
-- Move the program and its slips into the past.
create function pg_temp.shift(n int) returns void language sql as $$
  update public.programs set start_day = start_day - n, started_at = started_at - make_interval(days => n),
    ends_after_day = ends_after_day - n where user_id = pg_temp.me() and status = 'running';
  update public.devices set created_at = created_at - make_interval(days => n + 1) where user_id = pg_temp.me();
  update public.slips set day = day - n where user_id = pg_temp.me(); $$;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', false);

-- starting ------------------------------------------------------------------
create temp table t_ext (tok text, dev uuid, key text);
do $$
declare j jsonb; t text;
begin
  assert (select gate_rule_id from public.settings where user_id = pg_temp.me()) = pg_temp.rid('Homework before screens'), 'gate rule seeded';
  perform pg_temp.expect_error($q$select public.start_program(14)$q$, 'Pair a browser first');
  perform pg_temp.expect_error($q$select public.start_messaging_window()$q$, 'No program running');
  j := public.ext_pair(public.create_pairing_code(), 'Chrome'); t := j->>'token';
  insert into t_ext values (t, (j->>'device_id')::uuid, j->>'uninstall_key');
  perform public.ext_state(t, true, '1.0.0');
  perform pg_temp.expect_error($q$select public.start_program(14)$q$, 'Chrome: update the extension');
  perform public.ext_state(t, false, '1.1.0');
  perform pg_temp.expect_error($q$select public.start_program(14)$q$, 'Chrome: allow the extension in private');
  perform public.ext_state(t, true, '1.10.0');
  perform pg_temp.expect_error($q$select public.start_program(10)$q$, 'Pick 7, 14 or 30');
  -- a slip outside a program counts too, and has to be debriefed first
  perform public.log_slip();
  perform pg_temp.expect_error($q$select public.start_program(7)$q$, 'Debrief first');
  perform pg_temp.expect_error($q$select public.save_debrief('x', 'bored', 'aaa', 'bbb')$q$, 'Write what happened');
  perform pg_temp.expect_error($q$select public.save_debrief('Opened it', 'bored', 'aaa', '')$q$, 'both halves');
  perform pg_temp.debrief();
  assert pg_temp.open_slips() = 0, 'debriefed';
  delete from public.slips where user_id = pg_temp.me();
  perform public.start_program(7);
  perform pg_temp.expect_error($q$select public.start_program(7)$q$, 'already running');
  assert public.ext_state(t, true)->'program' = '{"day": 1, "length": 7, "banked": 0, "window_ends_at": null}'::jsonb, 'extension sees day 1';
end $$;

-- tighten, never loosen ----------------------------------------------------------
do $$
declare
  wake uuid := pg_temp.rid('5AM wake-up'); sat uuid := pg_temp.rid('SAT practice block'); wo uuid := pg_temp.rid('Workout');
  lock text := 'Locked during the program'; n uuid;
begin
  perform pg_temp.expect_error(format($q$select public.archive_rule(%L)$q$, wo), lock);
  perform pg_temp.expect_error(format($q$select public.save_rule(%L, 'Workout', 'manual', '{1,2,3}')$q$, wo), lock);
  perform pg_temp.expect_error(format($q$select public.save_rule(%L, 'Walk', 'manual', '{0,1,2,3,4,5,6}')$q$, wo), lock);
  perform pg_temp.expect_error(format($q$select public.save_rule(%L, '5AM wake-up', 'time_locked', '{0,1,2,3,4,5,6}', '04:30', '06:00')$q$, wake), lock);
  perform public.save_rule(wake, '5AM wake-up', 'time_locked', '{0,1,2,3,4,5,6}', '04:30', '05:00');
  perform pg_temp.expect_error(format($q$select public.save_rule(%L, 'SAT practice block', 'session', '{0,1,2,3,4,5,6}', null, null, 'sat', 30)$q$, sat), lock);
  perform public.save_rule(sat, 'SAT practice block', 'session', '{0,1,2,3,4,5,6}', null, null, 'sat', 60);
  perform public.discard_rule_change(sat);
  assert (select count(*) from public.rule_versions where rule_id = sat) = 1, 'a tightening made today can be dropped';
  n := public.save_rule(null, 'Read', 'manual', '{1}');  -- adding is tightening
  update public.rule_versions set created_at = now() - interval '1 day' where rule_id = n;
  perform pg_temp.expect_error(format($q$select public.discard_rule_change(%L)$q$, n), lock);

  perform pg_temp.expect_error($q$select public.save_focus_target(60)$q$, lock);
  perform public.save_focus_target(120);
  perform pg_temp.expect_error($q$select public.save_messaging_window(45)$q$, lock);
  perform public.save_messaging_window(20);
  assert (select (focus_target_minutes, messaging_window_minutes) = (120, 20) from public.settings_versions
          where user_id = pg_temp.me() and effective_from = pg_temp.today() + 1), 'both saved for tomorrow';

  perform pg_temp.expect_error(format($q$select public.remove_block_entry(%L)$q$,
    (select id from public.block_entries where user_id = pg_temp.me() and host = 'tiktok.com')), lock);
  -- holes: a weaker list entry that is more specific would win over a stronger one
  perform pg_temp.expect_error($q$select public.add_block_entry('focus', 'instagram.com/reels')$q$, lock);
  perform pg_temp.expect_error($q$select public.add_block_entry('focus', 'tiktok.com')$q$, lock);
  perform pg_temp.expect_error($q$select public.add_block_entry('messaging', 'm.tiktok.com')$q$, lock);
  perform pg_temp.expect_error($q$select public.add_block_entry('focus', 'm.youtube.com')$q$, lock);
  perform public.add_block_entry('scroll', 'reddit.com');
  perform public.add_block_entry('scroll', 'youtube.com');  -- sessions only -> all day is tighter
  perform pg_temp.expect_error(format($q$select public.remove_device(%L)$q$, (select dev from t_ext)), lock);
end $$;

-- messaging window -----------------------------------------------------------------
do $$
declare hw uuid := pg_temp.rid('Homework before screens'); st jsonb;
begin
  perform pg_temp.expect_error($q$select public.start_messaging_window()$q$, 'Homework before screens first');
  perform public.check_rule(hw, pg_temp.today());
  perform public.start_messaging_window();
  assert (select ends_at - started_at from public.messaging_windows where user_id = pg_temp.me()) = interval '30 minutes', '30 min today, not the 20 set for tomorrow';
  st := public.ext_state((select tok from t_ext));
  assert (st->'program'->>'window_ends_at')::timestamptz > now(), 'extension sees the window';
  perform pg_temp.expect_error($q$select public.start_messaging_window()$q$, 'Used today');
  perform pg_temp.expect_error(format($q$select public.uncheck_rule(%L, %L)$q$, hw, pg_temp.today()), 'can''t be undone');
end $$;

-- slips and banking -------------------------------------------------------------------
do $$
declare u uuid; t text := (select tok from t_ext); dv uuid := (select dev from t_ext); r jsonb;
begin
  perform pg_temp.shift(3);  -- day 4, three clean days
  assert (public.ext_state(t, true)->'program'->>'banked')::int = 3, 'three banked, today not yet';
  u := public.start_urge('stuck'); perform public.finish_urge(u, 'Water', 'beat');
  assert pg_temp.open_slips() = 0, 'beating it is not a slip';
  u := public.start_urge('stuck'); perform public.finish_urge(u, 'Water', 'gave_in');
  r := public.ext_report_block(t, 'https://www.tiktok.com/');
  perform public.ext_finish_urge(t, (r->>'urge_id')::uuid, 'bored', 'Water', 'gave_in');
  assert pg_temp.open_slips() = 2, 'gave in, in the app and on the block page';
  perform pg_temp.debrief();
  assert pg_temp.open_slips() = 0, 'one debrief covers both';

  assert public.report_blocker_missing(dv), 'reports that a program is on';
  assert public.report_blocker_missing(dv), 'and again';
  assert pg_temp.open_slips() = 1, 'one tamper slip a day';
  perform public.ext_state(t, false); perform public.ext_state(t, false);
  assert pg_temp.open_slips() = 2, 'private windows turned off: one slip';
  perform public.ext_state(t, true); perform pg_temp.debrief();

  perform pg_temp.shift(1);  -- day 5
  assert (public.ext_state(t, true)->'program'->>'banked')::int = 3, 'the slipped day does not count, the three stay';
  perform pg_temp.shift(3);  -- day 8: 3 + days 5, 6, 7 = 6 clean
  assert (pg_temp.prog()).status = 'running' and private.banked_days(pg_temp.prog(), pg_temp.today()) = 6, 'day 8, one to go';
  perform pg_temp.shift(1);
  perform public.settle_sessions();
  assert (pg_temp.prog()).status = 'finished', 'finished after 7 clean days';
  assert (pg_temp.prog()).finished_day = pg_temp.today() - 1, 'on the day the seventh was completed';
  assert public.ext_state(t, true)->'program' = 'null'::jsonb, 'blocking lifts';
  perform public.archive_rule(pg_temp.rid('Workout'));  -- unlocked
  assert not public.report_blocker_missing(dv), 'no program, no tamper slip';
  assert pg_temp.open_slips() = 0, 'still none';
end $$;

-- ending early ----------------------------------------------------------------------------
do $$
begin
  delete from public.slips where user_id = pg_temp.me();
  perform public.start_program(14);
  perform public.end_program(); perform public.end_program();
  assert pg_temp.open_slips() = 1, 'one slip';
  perform pg_temp.expect_error($q$select public.save_focus_target(10)$q$, 'Locked');
  perform public.settle_sessions();
  assert (pg_temp.prog()).status = 'running', 'holds until midnight';
  perform public.keep_program();
  assert (pg_temp.prog()).ends_after_day is null, 'can be taken back before midnight';
  perform public.end_program();
  perform pg_temp.shift(1);
  perform public.settle_sessions();
  assert (pg_temp.prog()).status = 'ended', 'ended after midnight';
end $$;

-- uninstalling ------------------------------------------------------------------------------
do $$
declare dv uuid := (select dev from t_ext);
begin
  delete from public.slips where user_id = pg_temp.me();
  perform public.start_program(7);
  assert public.ext_uninstalled(dv, (select key from t_ext)), 'logged';
  assert (select count(*) from public.slips where user_id = pg_temp.me() and kind = 'blocker_removed') = 1, 'removing it is a slip';
  -- three days later, never having opened the app: each of those days slipped
  perform pg_temp.shift(3);
  update public.devices set revoked_at = revoked_at - interval '3 days' where id = dv;
  perform public.settle_sessions(); perform public.settle_sessions();
  assert (select count(*) from public.slips where user_id = pg_temp.me()) = 4, 'removal day plus three days without a blocker';
  assert private.banked_days(pg_temp.prog(), pg_temp.today()) = 0, 'nothing banked while it is gone';
end $$;

-- access ---------------------------------------------------------------------------------------
set role authenticated;
do $$ begin
  perform pg_temp.expect_error($q$delete from public.slips$q$, 'permission denied');
  perform pg_temp.expect_error($q$update public.programs set length_days = 7$q$, 'permission denied');
end $$;
set role anon;
do $$ begin
  perform pg_temp.expect_error($q$select public.start_program(7)$q$, 'permission denied');
end $$;
reset role;

\echo 0003_program_slips ok
