-- Christmas 2569 greeting + anonymous happiness survey (owner 2026-12-22). Applied to production 2026-12-22;
-- this file records what was applied.
-- * Open 2026-12-25 09:05 to 2027-01-01 00:00 Bangkok. One answer per person.
-- * Anonymous: survey_responses holds no person and no timestamp; survey_submissions only records THAT someone
--   answered (to stop a second answer), and the two tables share nothing that links an answer to a person.
-- * Both tables have RLS on and no policies, and no grants: only the functions below read or write them.
-- * Only คุณนัน (employee 90016) can read the answers, combined, in random order, with no names or dates.
-- * The announcement for 25 Dec 09:05 was scheduled separately (ticker title
--   "Merry Christmas! 🎄 ร่วมทำแบบสอบถามความสุขในการทำงาน (ไม่ระบุตัวตน)").

create table if not exists public.survey_responses (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  survey_key text not null,
  rating int not null check (rating between 1 and 5),
  liked text,
  improve text
);

create table if not exists public.survey_submissions (
  survey_key text not null,
  profile_id uuid not null,
  primary key (survey_key, profile_id)
);

alter table public.survey_responses enable row level security;
alter table public.survey_submissions enable row level security;
revoke all on public.survey_responses from public, anon, authenticated;
revoke all on public.survey_submissions from public, anon, authenticated;

create or replace function public.xmas_survey_window()
returns table (opens_at timestamptz, closes_at timestamptz)
language sql
immutable
as $$ select timestamptz '2026-12-25 09:05:00+07', timestamptz '2027-01-01 00:00:00+07' $$;

-- whether the survey is open now and whether the signed-in person has already answered
create or replace function public.get_my_xmas_survey_status()
returns table (is_open boolean, submitted boolean)
language sql
stable
security definer
set search_path = public
as $$
  select now() >= w.opens_at and now() < w.closes_at,
         exists (select 1 from survey_submissions s where s.survey_key = 'xmas-2569' and s.profile_id = auth.uid())
    from xmas_survey_window() w;
$$;
revoke all on function public.get_my_xmas_survey_status() from public, anon;
grant execute on function public.get_my_xmas_survey_status() to authenticated;

create or replace function public.submit_xmas_survey(p_rating int, p_liked text, p_improve text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v_org uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if not exists (select 1 from xmas_survey_window() w where now() >= w.opens_at and now() < w.closes_at) then
    raise exception 'แบบสอบถามยังไม่เปิดหรือปิดไปแล้ว';
  end if;
  if p_rating is null or p_rating < 1 or p_rating > 5 then raise exception 'กรุณาให้คะแนน 1-5'; end if;
  select org_id into v_org from profiles where id = auth.uid();
  insert into survey_submissions (survey_key, profile_id) values ('xmas-2569', auth.uid())
    on conflict do nothing;
  if not found then raise exception 'คุณตอบแบบสอบถามนี้ไปแล้ว'; end if;
  insert into survey_responses (org_id, survey_key, rating, liked, improve)
  values (v_org, 'xmas-2569', p_rating, nullif(btrim(left(p_liked, 2000)), ''), nullif(btrim(left(p_improve, 2000)), ''));
end;
$$;
revoke all on function public.submit_xmas_survey(int, text, text) from public, anon;
grant execute on function public.submit_xmas_survey(int, text, text) to authenticated;

-- answers for คุณนัน only (employee 90016); everyone else gets 'not allowed'
create or replace function public.get_xmas_survey_results()
returns table (rating int, liked text, improve text, total_answered bigint, total_staff bigint)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not exists (select 1 from profiles p join employees e on e.id = p.employee_id
                  where p.id = auth.uid() and e.employee_code = '90016' and e.deleted_at is null) then
    raise exception 'not allowed';
  end if;
  return query
    select r.rating, r.liked, r.improve,
           (select count(*) from survey_submissions s where s.survey_key = 'xmas-2569'),
           (select count(*) from profiles p join employees e on e.id = p.employee_id
             where p.is_active and e.deleted_at is null and e.employment_status in ('active', 'probation'))
      from survey_responses r where r.survey_key = 'xmas-2569'
     order by random();
end;
$$;
revoke all on function public.get_xmas_survey_results() from public, anon;
grant execute on function public.get_xmas_survey_results() to authenticated;
