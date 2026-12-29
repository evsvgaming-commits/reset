-- Tests for 0004. The clock cannot be faked, so the hour rule is tested by
-- moving the user's timezone until it is the wanted time of day there.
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
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000c1', 'p6@example.com');
alter table auth.users enable trigger enforce_single_user;
create or replace function pg_temp.me() returns uuid language sql as $$ select '00000000-0000-0000-0000-0000000000c1'::uuid $$;
-- A fixed-offset zone where the local hour is now p_hour.
create function pg_temp.set_hour(p_hour int) returns void language plpgsql as $$
declare off int := (p_hour - extract(hour from now() at time zone 'UTC')::int + 36) % 24 - 12;
begin
  -- POSIX sign is inverted
  update public.settings set timezone = 'X' || case when off > 0 then '-' else '+' end || abs(off) where user_id = pg_temp.me();
  assert extract(hour from private.local_now(pg_temp.me())) = p_hour, 'clock helper';
end $$;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', false);

-- which week can be reviewed (Sunday 3 Jan 2027 ends the week of 28 Dec)
do $$ begin
  assert private.reviewable_week('2027-01-03 17:59') = '2026-12-21', 'before Sunday 18:00: the week before';
  assert private.reviewable_week('2027-01-03 18:00') = '2026-12-28', 'Sunday 18:00: this week';
  assert private.reviewable_week('2027-01-04 00:00') = '2026-12-28', 'still open on Monday';
  assert private.reviewable_week('2027-01-10 17:59') = '2026-12-28', 'until the next one opens';
end $$;

do $$
declare today date; wk date;
begin
  perform pg_temp.set_hour(17);
  today := private.local_today(pg_temp.me());
  perform pg_temp.expect_error(format($q$select public.save_evening_review(%L, 'Good day', 'sat', '16:00')$q$, today), 'Opens at 18:00');
  perform pg_temp.set_hour(18);
  today := private.local_today(pg_temp.me());
  perform pg_temp.expect_error(format($q$select public.save_evening_review(%L, 'Good day', 'sat', '16:00')$q$, today - 1), 'Past days are read-only');
  perform pg_temp.expect_error(format($q$select public.save_evening_review(%L, ' ', 'sat', '16:00')$q$, today), 'Write one line');
  perform pg_temp.expect_error(format($q$select public.save_evening_review(%L, 'Good day', 'sat', null)$q$, today), 'first block');
  perform public.save_evening_review(today, 'Started late', 'sat', '16:00');
  perform public.save_evening_review(today, 'Started late, finished', 'homework', '15:30');
  assert (select count(*) = 1 and max(line) = 'Started late, finished' from public.evening_reviews where user_id = pg_temp.me()), 'editable the same evening';

  wk := private.reviewable_week(private.local_now(pg_temp.me()));
  update public.settings set start_day = wk + 7 where user_id = pg_temp.me();
  perform pg_temp.expect_error(format($q$select public.save_weekly_review(%L, 'Phone out of the room')$q$, wk), 'Opens Sunday');
  update public.settings set start_day = wk + 6 where user_id = pg_temp.me();
  perform pg_temp.expect_error(format($q$select public.save_weekly_review(%L, 'Phone out of the room')$q$, wk - 7), 'closed');
  perform public.save_weekly_review(wk, 'Phone out of the room');
  assert (select change from public.weekly_reviews where user_id = pg_temp.me() and week_start = wk) = 'Phone out of the room', 'saved';
end $$;

set role authenticated;
do $$ begin
  perform pg_temp.expect_error($q$delete from public.evening_reviews$q$, 'permission denied');
end $$;
set role anon;
do $$ begin
  perform pg_temp.expect_error($q$select public.save_weekly_review(current_date, 'abc')$q$, 'permission denied');
end $$;
reset role;
\echo 0004_reviews ok
