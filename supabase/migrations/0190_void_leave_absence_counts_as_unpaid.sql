-- A void leave request (0188) whose day the employee took off anyway counts as unpaid leave (owner 2026-12-22).
-- Every night at 00:25 Bangkok, for each day of a void request that has passed:
--   * skipped when the employee clocked in that day, or it was not a working day (day off / holiday / shift day off),
--     or another approved leave already covers it, or it was already converted;
--   * otherwise an approved ลาไม่รับค่าจ้าง (full day) is recorded for that day, attendance shows "ลา", the payroll
--     deducts it like any unpaid leave, and the employee is told.
-- leave_requests.converted_from_request_id links the unpaid day to the void request it came from.

alter table public.leave_requests add column if not exists converted_from_request_id uuid references public.leave_requests(id) on delete set null;

create or replace function public.convert_void_leave_absences()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := (now() at time zone 'Asia/Bangkok')::date;
  v_unpaid uuid;
  r record;
  d date;
  v_year int;
  v_count int := 0;
  v_new uuid;
  v_prev_trusted text;
begin
  for r in select l.* from leave_requests l
           where l.status = 'cancelled' and l.cancelled_reason like 'โมฆะ%' and l.start_date < v_today
  loop
    select id into v_unpaid from leave_types where org_id = r.org_id and code = 'UNPAID' and is_active limit 1;
    continue when v_unpaid is null;

    for d in select g::date from generate_series(r.start_date, least(r.end_date, v_today - 1), interval '1 day') g
    loop
      -- worked, or not a working day
      continue when exists (select 1 from attendance_records a where a.employee_id = r.employee_id and a.work_date = d
                              and (a.clock_in_server_at is not null or a.status::text in ('day_off', 'holiday', 'leave', 'work_from_home', 'off_site')));
      continue when exists (select 1 from shift_assignments s where s.employee_id = r.employee_id and s.work_date = d and s.is_day_off);
      continue when exists (select 1 from company_holidays h where h.org_id = r.org_id and h.holiday_date = d);
      -- already covered or already converted
      continue when exists (select 1 from leave_requests x where x.employee_id = r.employee_id and x.status = 'approved'
                              and d between x.start_date and x.end_date);
      continue when exists (select 1 from leave_requests x where x.converted_from_request_id = r.id and x.start_date = d);

      -- make room in the unpaid allowance so the balance check cannot block the record
      v_year := extract(year from d)::int;
      insert into leave_balances (employee_id, leave_type_id, year, entitled_days, used_days, pending_days)
      values (r.employee_id, v_unpaid, v_year, 0, 0, 0)
      on conflict (employee_id, leave_type_id, year) do nothing;
      update leave_balances set entitled_days = used_days + pending_days - carried_over_days + 1
       where employee_id = r.employee_id and leave_type_id = v_unpaid and year = v_year
         and entitled_days + carried_over_days - used_days - pending_days < 1;

      insert into leave_requests (org_id, employee_id, leave_type_id, start_date, end_date, unit, total_days, status, reason, converted_from_request_id)
      values (r.org_id, r.employee_id, v_unpaid, d, d, 'full_day', 1, 'approved',
              'หยุดงานโดยใบลาไม่ได้รับอนุมัติ (ใบลาเป็นโมฆะ) — นับเป็นลาไม่รับค่าจ้าง', r.id)
      returning id into v_new;

      v_prev_trusted := current_setting('app.trusted_attendance_write', true);
      perform set_config('app.trusted_attendance_write', 'true', true);
      insert into attendance_records (org_id, employee_id, work_date, status, late_minutes, early_leave_minutes, worked_minutes, needs_review)
      values (r.org_id, r.employee_id, d, 'leave', 0, 0, 0, false)
      on conflict (employee_id, work_date) do update
        set status = 'leave', late_minutes = 0, early_leave_minutes = 0, worked_minutes = 0
        where attendance_records.clock_in_server_at is null;
      perform set_config('app.trusted_attendance_write', coalesce(v_prev_trusted, ''), true);

      insert into notifications (org_id, profile_id, type, title, body, data, channel)
      select r.org_id, p.id, 'leave_unpaid_from_void', 'บันทึกเป็นลาไม่รับค่าจ้าง',
             'วันที่ ' || to_char(d, 'DD/MM/YYYY') || ' คุณหยุดงานแต่ใบลาไม่ได้รับอนุมัติ (เป็นโมฆะ) จึงนับเป็นลาไม่รับค่าจ้าง',
             jsonb_build_object('leave_request_id', v_new, 'void_request_id', r.id), 'in_app'::notification_channel
      from profiles p where p.employee_id = r.employee_id and p.is_active;

      v_count := v_count + 1;
    end loop;
  end loop;
  return v_count;
end;
$$;

revoke all on function public.convert_void_leave_absences() from public, anon, authenticated;

-- 00:25 Bangkok, after the void job (00:20)
select cron.schedule('convert-void-leave-absences', '25 17 * * *', $job$select public.convert_void_leave_absences()$job$);
