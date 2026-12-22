-- Leave requests name the employee as "ชื่อ นามสกุล (ชื่อเล่น) · ตำแหน่ง" everywhere (owner 2026-12-22):
-- leave notifications (rewritten in place) and the line managers' queue (adds position_title).
do $mig$
declare
  f text;
  v_def text;
  v_old text := $q$first_name || ' ' || last_name || coalesce(' (' || nullif(nickname, '') || ')', '')$q$;
  v_new text := $q$first_name || ' ' || last_name || coalesce(' (' || nullif(nickname, '') || ')', '') || coalesce(' · ' || (select jp.title from job_positions jp where jp.id = job_position_id), '')$q$;
begin
  foreach f in array array['notify_leave_request_submitted', 'decide_leave_request', 'void_expired_leave_requests'] loop
    v_def := pg_get_functiondef((select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = f));
    if position(v_old in v_def) = 0 then raise exception '%: expected text not found', f; end if;
    execute replace(v_def, v_old, v_new);
  end loop;
end
$mig$;
revoke all on function public.void_expired_leave_requests() from public, anon, authenticated;

drop function if exists public.get_manager_leave_queue();
create function public.get_manager_leave_queue()
returns table(id uuid, employee_code text, employee_name text, nickname text, leave_type_name text, start_date date, end_date date,
              unit text, start_time time, end_time time, total_days numeric, reason text, created_at timestamptz,
              approval_deadline date, approvals_given smallint, approvals_required smallint, position_title text)
language sql stable security definer set search_path = public as $$
  select l.id, e.employee_code, e.first_name || ' ' || e.last_name, e.nickname, t.name_th,
         l.start_date, l.end_date, l.unit::text, l.start_time, l.end_time, l.total_days, l.reason, l.created_at,
         l.approval_deadline, l.approvals_given, l.approvals_required, jp.title
    from leave_requests l
    join employees e on e.id = l.employee_id
    join leave_types t on t.id = l.leave_type_id
    left join job_positions jp on jp.id = e.job_position_id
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
