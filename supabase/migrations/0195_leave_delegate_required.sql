-- Every leave request an employee sends (all types, WFH / off-site included) must name who covers their work
-- (leave_requests.delegate_employee_id) — owner 2026-12-22. Leave HR records for someone else and system-made rows
-- are exempt. The person named is told, and the line managers' queue returns the name.

create or replace function public.require_leave_delegate()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or new.employee_id is distinct from current_employee_id() then
    return new;  -- system rows, or HR recording leave for someone else
  end if;
  if new.delegate_employee_id is null then
    raise exception 'กรุณาเลือกผู้รับผิดชอบงานแทนระหว่างที่ลา';
  end if;
  if new.delegate_employee_id = new.employee_id then
    raise exception 'ผู้รับผิดชอบงานแทนต้องไม่ใช่ตัวคุณเอง';
  end if;
  if not exists (select 1 from employees e where e.id = new.delegate_employee_id and e.org_id = new.org_id
                   and e.deleted_at is null and e.employment_status in ('active', 'probation')) then
    raise exception 'ผู้รับผิดชอบงานแทนไม่ถูกต้อง';
  end if;
  return new;
end;
$$;

-- NOTE: the trigger below is switched on only once the employee app with the delegate field is live (0195b).
drop trigger if exists trg_leave_requests_a_delegate on public.leave_requests;
create trigger trg_leave_requests_a_delegate before insert on public.leave_requests
  for each row execute function public.require_leave_delegate();

create or replace function public.notify_leave_delegate()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
  v_type text;
begin
  if new.delegate_employee_id is null then
    return new;
  end if;
  select first_name || ' ' || last_name || coalesce(' (' || nullif(nickname, '') || ')', '') into v_name from employees where id = new.employee_id;
  select name_th into v_type from leave_types where id = new.leave_type_id;
  insert into notifications (org_id, profile_id, type, title, body, data, channel)
  select new.org_id, p.id, 'leave_delegate_assigned', 'คุณถูกระบุให้รับผิดชอบงานแทน',
         coalesce(v_name, 'พนักงาน') || ' · ' || coalesce(v_type, 'ลา') || ' ' || to_char(new.start_date, 'DD/MM')
           || case when new.end_date <> new.start_date then ' - ' || to_char(new.end_date, 'DD/MM') else '' end,
         jsonb_build_object('leave_request_id', new.id), 'in_app'::notification_channel
  from profiles p where p.employee_id = new.delegate_employee_id and p.is_active;
  return new;
end;
$$;

drop trigger if exists trg_leave_requests_notify_delegate on public.leave_requests;
create trigger trg_leave_requests_notify_delegate after insert on public.leave_requests
  for each row execute function public.notify_leave_delegate();

-- line managers' queue: + who covers
drop function if exists public.get_manager_leave_queue();
create function public.get_manager_leave_queue()
returns table(id uuid, employee_code text, employee_name text, nickname text, leave_type_name text, start_date date, end_date date,
              unit text, start_time time, end_time time, total_days numeric, reason text, created_at timestamptz,
              approval_deadline date, approvals_given smallint, approvals_required smallint, position_title text, delegate_name text)
language sql stable security definer set search_path = public as $$
  select l.id, e.employee_code, e.first_name || ' ' || e.last_name, e.nickname, t.name_th,
         l.start_date, l.end_date, l.unit::text, l.start_time, l.end_time, l.total_days, l.reason, l.created_at,
         l.approval_deadline, l.approvals_given, l.approvals_required, jp.title,
         d.first_name || ' ' || d.last_name || coalesce(' (' || nullif(d.nickname, '') || ')', '')
    from leave_requests l
    join employees e on e.id = l.employee_id
    join leave_types t on t.id = l.leave_type_id
    left join job_positions jp on jp.id = e.job_position_id
    left join employees d on d.id = l.delegate_employee_id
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
