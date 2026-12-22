-- A leave request that does not reach its approvals in time is void (owner 2026-12-22).
--   approval_deadline = 3 days after the day the request was sent (owner 2026-12-22: "ให้เวลา 3 วัน"),
--                       whatever the leave dates are.
--   Every night at 00:20 Bangkok, a request still pending after its deadline is cancelled as void
--   (cancelled_reason starts with 'โมฆะ'), its leave days go back to the balance, and the employee and the
--   approvers are told. Requests pending when this was introduced got until the end of 2026-12-23.

alter table public.leave_requests add column if not exists approval_deadline date;

create or replace function public.set_leave_approval_deadline()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_sent date := (coalesce(new.created_at, now()) at time zone 'Asia/Bangkok')::date;
begin
  if new.approval_deadline is null then
    new.approval_deadline := v_sent + 3;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_leave_requests_deadline on public.leave_requests;
create trigger trg_leave_requests_deadline before insert on public.leave_requests
  for each row execute function public.set_leave_approval_deadline();

update public.leave_requests
   set approval_deadline = greatest((created_at at time zone 'Asia/Bangkok')::date + 3, date '2026-12-23')
 where status = 'pending' and approval_deadline is null;

create or replace function public.void_expired_leave_requests()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := (now() at time zone 'Asia/Bangkok')::date;
  r record;
  v_count int := 0;
  v_reason text;
  v_type text;
  v_name text;
begin
  for r in select * from leave_requests where status = 'pending' and approval_deadline is not null and approval_deadline < v_today
           for update
  loop
    v_reason := 'โมฆะ: ไม่ได้รับอนุมัติครบ ' || coalesce(r.approvals_required, 2) || ' เสียงภายใน '
                || to_char(r.approval_deadline, 'DD/MM/YYYY') || ' (ได้ ' || coalesce(r.approvals_given, 0) || ' เสียง)';

    update approval_steps set status = 'cancelled', acted_at = now(), comment = 'หมดเขตอนุมัติ — ใบลาเป็นโมฆะ'
     where request_type = 'leave' and request_id = r.id and status = 'pending';
    update leave_requests set status = 'cancelled', cancelled_at = now(), cancelled_reason = v_reason
     where id = r.id;

    select name_th into v_type from leave_types where id = r.leave_type_id;
    select coalesce(nickname, first_name) || ' ' || last_name into v_name from employees where id = r.employee_id;

    insert into notifications (org_id, profile_id, type, title, body, data, channel)
    select r.org_id, p.id, 'leave_request_void', 'ใบลาเป็นโมฆะ',
           coalesce(v_type, 'ใบลา') || ' ' || to_char(r.start_date, 'DD/MM') || ' ไม่ได้รับอนุมัติครบ ' || coalesce(r.approvals_required, 2)
             || ' เสียงภายในกำหนด — ถ้ายังต้องการลา กรุณายื่นใหม่',
           jsonb_build_object('leave_request_id', r.id), 'in_app'::notification_channel
    from profiles p where p.employee_id = r.employee_id and p.is_active;

    insert into notifications (org_id, profile_id, type, title, body, data, channel)
    select distinct r.org_id, p.id, 'leave_request_void', 'ใบลาที่รอคุณอนุมัติเป็นโมฆะแล้ว',
           coalesce(v_name, 'พนักงาน') || ' · ' || coalesce(v_type, 'ใบลา') || ' ' || to_char(r.start_date, 'DD/MM') || ' (หมดเขตอนุมัติ)',
           jsonb_build_object('leave_request_id', r.id), 'in_app'::notification_channel
    from approval_steps s join profiles p on p.employee_id = s.approver_employee_id and p.is_active
    where s.request_type = 'leave' and s.request_id = r.id and s.comment = 'หมดเขตอนุมัติ — ใบลาเป็นโมฆะ';

    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

revoke all on function public.void_expired_leave_requests() from public, anon, authenticated;

-- 00:20 Bangkok (after the 00:15 offboarding job)
select cron.schedule('void-expired-leave-requests', '20 17 * * *', $job$select public.void_expired_leave_requests()$job$);

-- line managers' queue now also returns the deadline
drop function if exists public.get_manager_leave_queue();
create function public.get_manager_leave_queue()
returns table(id uuid, employee_code text, employee_name text, nickname text, leave_type_name text, start_date date, end_date date,
              unit text, start_time time, end_time time, total_days numeric, reason text, created_at timestamptz,
              approval_deadline date, approvals_given smallint, approvals_required smallint)
language sql stable security definer set search_path = public as $$
  select l.id, e.employee_code, e.first_name || ' ' || e.last_name, e.nickname, t.name_th,
         l.start_date, l.end_date, l.unit::text, l.start_time, l.end_time, l.total_days, l.reason, l.created_at,
         l.approval_deadline, l.approvals_given, l.approvals_required
    from leave_requests l
    join employees e on e.id = l.employee_id
    join leave_types t on t.id = l.leave_type_id
    where l.org_id = current_org_id()
      and l.status = 'pending'
      and ((l.approval_stage = 'manager' and is_line_manager_of(l.employee_id))
           or (l.approval_stage = 'voting' and exists (
                 select 1 from approval_steps s
                 where s.request_type = 'leave' and s.request_id = l.id
                   and s.approver_employee_id = current_employee_id() and s.status = 'pending')))
    order by l.approval_deadline nulls last, l.created_at;
$$;
grant execute on function public.get_manager_leave_queue() to authenticated;
