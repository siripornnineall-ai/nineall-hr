-- Christmas 2569 greeting + anonymous happiness survey (owner 2026-12-22).
-- Open 25 Dec 2026 09:05 to 31 Dec 2026 23:59 (Bangkok). One answer per person.
-- Anonymity: answers (survey_responses) carry no person, no profile and no time of day; who has answered is kept
-- apart (survey_submissions) only to stop a second answer. Both tables have RLS on with no policies: everything goes
-- through the functions below. Only คุณนัน (จิรนันท์, 90016) can read the answers.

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
revoke all on public.survey_responses, public.survey_submissions from anon, authenticated;

create or replace function public.xmas_survey_window()
returns table (opens_at timestamptz, closes_at timestamptz)
language sql immutable
as $$ select timestamptz '2026-12-25 09:05:00+07', timestamptz '2027-01-01 00:00:00+07' $$;

-- { open, submitted } for the signed-in person
create or replace function public.get_my_xmas_survey_status()
returns table (is_open boolean, submitted boolean)
language sql stable security definer set search_path = public
as $$
  select now() >= w.opens_at and now() < w.closes_at,
         exists (select 1 from survey_submissions s where s.survey_key = 'xmas-2569' and s.profile_id = auth.uid())
    from xmas_survey_window() w;
$$;

create or replace function public.submit_xmas_survey(p_rating int, p_liked text, p_improve text)
returns void
language plpgsql security definer set search_path = public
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

-- answers for คุณนัน only, in random order (no link to who or when)
create or replace function public.get_xmas_survey_results()
returns table (rating int, liked text, improve text, total_answered bigint, total_staff bigint)
language plpgsql stable security definer set search_path = public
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

revoke all on function public.get_my_xmas_survey_status(), public.submit_xmas_survey(int, text, text),
  public.get_xmas_survey_results() from public, anon;
grant execute on function public.get_my_xmas_survey_status(), public.submit_xmas_survey(int, text, text),
  public.get_xmas_survey_results() to authenticated;

-- the ticker / announcement, published 25 Dec 09:05 until 31 Dec
insert into public.announcements (org_id, title, body, attachment_file_paths, target_type, target_ids, publish_at, expire_at, status)
select '00000000-0000-0000-0000-000000000001',
  'Merry Christmas! 🎄 ร่วมทำแบบสอบถามความสุขในการทำงาน (ไม่ระบุตัวตน)',
  E'สุขสันต์วันคริสต์มาสนะทุกคน 🎁\nขอบคุณที่ตั้งใจทำงานกันมาตลอดทั้งปี\nขอให้มีความสุข สุขภาพแข็งแรง\nและให้อภัย รักกันนะ\n\nปีหน้าจะยิ่งยาก แต่เราจะสู้ต่อไป ไม่ยอมแพ้\nจนเราจะเป็นแชมป์อีกปี ❤️\n\n🎁 ของขวัญจากคุณถึงบริษัท: ใช้เวลาแค่ 2 นาที บอกเราหน่อยว่าทำงานที่นี่มีความสุขแค่ไหน และอยากให้เราปรับอะไรในปีหน้า ทำแบบสอบถามได้ที่หน้าแรกของแอป (ตอบได้ถึง 31 ธ.ค. 2569)',
  '[]'::jsonb, 'all', '{}', timestamptz '2026-12-25 09:05:00+07', timestamptz '2027-01-01 00:00:00+07', 'published'
where not exists (select 1 from public.announcements where title like 'Merry Christmas! 🎄 ร่วมทำแบบสอบถาม%');
