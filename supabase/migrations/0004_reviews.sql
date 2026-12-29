-- Reset: phase 6. Evening and weekly reviews.
-- Evening review: opens 18:00, for today only, editable until midnight.
-- Weekly review: a week runs Monday to Sunday and its review opens Sunday 18:00.
-- It stays open until the next one opens.

create table public.evening_reviews (
  user_id     uuid not null references auth.users (id) on delete cascade,
  day         date not null,
  line        text not null check (char_length(line) between 3 and 200),
  block_tag   text not null check (block_tag in ('homework', 'sat', 'business', 'reading', 'other')),
  block_time  time not null,               -- first focus block, tomorrow
  created_at  timestamptz not null default now(),
  primary key (user_id, day)
);

create table public.weekly_reviews (
  user_id     uuid not null references auth.users (id) on delete cascade,
  week_start  date not null check (extract(isodow from week_start) = 1),
  change      text not null check (char_length(change) between 3 and 200),
  created_at  timestamptz not null default now(),
  primary key (user_id, week_start)
);

alter table public.evening_reviews enable row level security;
alter table public.weekly_reviews  enable row level security;
create policy "read own" on public.evening_reviews for select to authenticated using (user_id = (select auth.uid()));
create policy "read own" on public.weekly_reviews  for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.evening_reviews, public.weekly_reviews from anon;
revoke insert, update, delete, truncate on public.evening_reviews, public.weekly_reviews from authenticated;

-- Monday of the latest week whose review has opened (Monday 00:00 + 6 days 18 h).
create function private.reviewable_week(p_local timestamp) returns date
language sql immutable set search_path = '' as $$
  select date_trunc('week', p_local - interval '6 days 18 hours')::date;
$$;

create function public.save_evening_review(p_day date, p_line text, p_tag text, p_time time) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid   uuid := private.require_user();
  lnow  timestamp := private.local_now(uid);
  l     text := btrim(coalesce(p_line, ''));
begin
  if p_day is distinct from lnow::date then
    raise exception 'Past days are read-only.';
  end if;
  if lnow::time < '18:00' then
    raise exception 'Opens at 18:00.';
  end if;
  if char_length(l) not between 3 and 200 then
    raise exception 'Write one line, 3 to 200 characters.';
  end if;
  if p_tag is null or p_tag not in ('homework', 'sat', 'business', 'reading', 'other') or p_time is null then
    raise exception 'Set the first block for tomorrow.';
  end if;
  insert into public.evening_reviews (user_id, day, line, block_tag, block_time)
    values (uid, p_day, l, p_tag, p_time)
    on conflict (user_id, day) do update set
      line = excluded.line, block_tag = excluded.block_tag, block_time = excluded.block_time;
end $$;

create function public.save_weekly_review(p_week_start date, p_change text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid  uuid := private.require_user();
  c    text := btrim(coalesce(p_change, ''));
begin
  if p_week_start is distinct from private.reviewable_week(private.local_now(uid)) then
    raise exception 'That week is closed.';
  end if;
  if p_week_start + 6 < (select start_day from public.settings where user_id = uid) then
    raise exception 'Opens Sunday at 18:00.';
  end if;
  if char_length(c) not between 3 and 200 then
    raise exception 'Write one change, 3 to 200 characters.';
  end if;
  insert into public.weekly_reviews (user_id, week_start, change) values (uid, p_week_start, c)
    on conflict (user_id, week_start) do update set change = excluded.change;
end $$;

revoke execute on all functions in schema private from public, anon, authenticated;
revoke execute on function public.save_evening_review(date, text, text, time), public.save_weekly_review(date, text)
  from public, anon;
grant execute on function public.save_evening_review(date, text, text, time), public.save_weekly_review(date, text)
  to authenticated;
