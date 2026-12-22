-- Top 5 leave takers, shown privately (owner 2026-12-22): each person in the top 5 sees a warning about themselves
-- only; admins / HR / line managers see the list. Counted for the current calendar year:
--   approved SICK + PERSONAL + VACATION days / months worked this year (from the later of 1 Jan and the hire date).
--   ลาไม่รับค่าจ้าง is not counted (owner).
-- Left out: under 2 months of service, leave-exempt executives and freelancers (contract).

create or replace function public.leave_rank_table()
returns table (employee_id uuid, org_id uuid, nickname text, full_name text, department text,
               months numeric, total_days numeric, sick numeric, personal numeric, vacation numeric,
               per_month numeric, rank int, company_avg numeric)
language sql
stable
security definer
set search_path = public
as $$
  with today as (select (now() at time zone 'Asia/Bangkok')::date d),
  base as (
    select e.id, e.org_id, coalesce(e.nickname, e.first_name) nick, e.first_name || ' ' || e.last_name fname, dp.name dept,
           greatest(e.hire_date, make_date(extract(year from t.d)::int, 1, 1)) st, t.d
      from employees e cross join today t left join departments dp on dp.id = e.department_id
     where e.deleted_at is null and e.employment_status in ('active', 'probation')
       and not e.leave_exempt and e.employment_type <> 'contract'
       and e.hire_date <= (t.d - interval '2 months')::date),
  lv as (
    select b.id,
           sum(l.total_days) filter (where lt.code = 'SICK') sick,
           sum(l.total_days) filter (where lt.code = 'PERSONAL') personal,
           sum(l.total_days) filter (where lt.code = 'VACATION') vacation
      from base b
      join leave_requests l on l.employee_id = b.id and l.status = 'approved' and l.start_date >= b.st and l.start_date <= b.d
      join leave_types lt on lt.id = l.leave_type_id and lt.code in ('SICK', 'PERSONAL', 'VACATION')
     group by b.id),
  agg as (
    select b.id, b.org_id, b.nick, b.fname, b.dept,
           round(greatest((b.d - b.st + 1) / 30.44, 1)::numeric, 1) months,
           coalesce(lv.sick, 0) sick, coalesce(lv.personal, 0) personal, coalesce(lv.vacation, 0) vacation
      from base b left join lv on lv.id = b.id),
  scored as (
    select a.*, a.sick + a.personal + a.vacation total,
           round((a.sick + a.personal + a.vacation) / a.months, 2) pm
      from agg a)
  select s.id, s.org_id, s.nick, s.fname, s.dept, s.months, s.total, s.sick, s.personal, s.vacation, s.pm,
         (rank() over (partition by s.org_id order by s.pm desc))::int,
         round(sum(s.total) over (partition by s.org_id) / nullif(sum(s.months) over (partition by s.org_id), 0), 2)
    from scored s;
$$;
revoke all on function public.leave_rank_table() from public, anon, authenticated;

-- the signed-in employee's own row, only when they are in the top 5 with leave taken
create or replace function public.get_my_leave_rank()
returns table (rank int, per_month numeric, company_avg numeric, total_days numeric, months numeric)
language sql
stable
security definer
set search_path = public
as $$
  select r.rank, r.per_month, r.company_avg, r.total_days, r.months
    from leave_rank_table() r
   where r.employee_id = current_employee_id() and r.rank <= 5 and r.total_days > 0;
$$;
revoke all on function public.get_my_leave_rank() from public, anon;
grant execute on function public.get_my_leave_rank() to authenticated;

-- the top 5 for admins / HR / line managers
create or replace function public.get_leave_top5()
returns table (employee_id uuid, nickname text, full_name text, department text, months numeric, total_days numeric,
               sick numeric, personal numeric, vacation numeric, per_month numeric, rank int, company_avg numeric)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not (coalesce(is_admin_or_hr(), false) or coalesce(is_line_manager(), false)) then
    raise exception 'not allowed';
  end if;
  return query
    select r.employee_id, r.nickname, r.full_name, r.department, r.months, r.total_days, r.sick, r.personal, r.vacation,
           r.per_month, r.rank, r.company_avg
      from leave_rank_table() r
     where r.org_id = (select p.org_id from profiles p where p.id = auth.uid())
       and r.rank <= 5 and r.total_days > 0
     order by r.rank;
end;
$$;
revoke all on function public.get_leave_top5() from public, anon;
grant execute on function public.get_leave_top5() to authenticated;
