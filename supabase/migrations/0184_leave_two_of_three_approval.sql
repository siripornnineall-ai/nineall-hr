-- Leave approval by vote (owner 2026-12-20): every leave request (all leave types, WFH / off-site included) goes to
-- three approvers — the employee's line manager, HR and the super admin (จิรนันท์) — and needs 2 approvals.
--   * Approvers = the line manager (if they have an active login) + every active hr / super_admin login, never the
--     employee themself. When that leaves only 2 people (the manager IS HR / the super admin, or there is no
--     manager in the app), both must approve. With 1 person, that one decides.
--   * Everyone votes at the same time (no "manager first" order). A request is rejected as soon as 2 approvals can
--     no longer be reached.
--   * A leave entered by HR / admin for someone else (back-dated entries) keeps the single HR decision ('hr').
-- Requests still pending when this runs are moved onto the vote.

-- 1. columns --------------------------------------------------------------------------------------------------
alter table public.leave_requests drop constraint if exists leave_requests_approval_stage_check;
alter table public.leave_requests add constraint leave_requests_approval_stage_check
  check (approval_stage = any (array['manager', 'hr', 'voting', 'done']));
alter table public.leave_requests add column if not exists approvals_required smallint;
alter table public.leave_requests add column if not exists approvals_given smallint not null default 0;
alter table public.leave_requests add column if not exists rejections_given smallint not null default 0;

-- 2. who votes on an employee's leave ---------------------------------------------------------------------------
create or replace function public.leave_voters(p_employee_id uuid)
returns table(voter_employee_id uuid, voter_role text)
language sql
stable
security definer
set search_path = public
as $$
  with m as (select line_manager_of(p_employee_id) as id),
  admins as (
    select p.employee_id as id, min(p.role::text) as role
    from profiles p join employees e on e.id = p.employee_id
    where p.is_active and p.role in ('hr', 'super_admin') and p.employee_id is not null
      and p.org_id = e.org_id and e.org_id = (select org_id from employees where id = p_employee_id)
    group by p.employee_id
  ),
  mgr as (
    select m.id, 'manager'::text as role
    from m join profiles p on p.employee_id = m.id and p.is_active
    where m.id is not null and not exists (select 1 from admins a where a.id = m.id)
  )
  select id, role from (select id, role from mgr union all select id, role from admins) v
  where id is distinct from p_employee_id
  order by case role when 'manager' then 1 when 'hr' then 2 else 3 end, id;
$$;

-- 3. stage on insert ----------------------------------------------------------------------------------------------
create or replace function public.set_leave_approval_stage()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_voters int;
begin
  if new.status <> 'pending' then
    new.approval_stage := 'done';
    return new;
  end if;

  -- HR / admin recording leave for someone else: one HR decision, as before
  if is_admin_or_hr() and new.employee_id is distinct from current_employee_id() then
    new.approval_stage := 'hr';
    return new;
  end if;

  select count(*) into v_voters from leave_voters(new.employee_id);
  if v_voters = 0 then
    new.approval_stage := 'hr';
  else
    new.approval_stage := 'voting';
    new.approvals_required := least(2, v_voters);
    new.approvals_given := 0;
    new.rejections_given := 0;
  end if;
  return new;
end;
$$;

-- 4. approval steps: one per voter --------------------------------------------------------------------------------
create or replace function public.create_leave_approval_steps()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.approval_stage = 'voting' then
    insert into approval_steps (org_id, request_type, request_id, step_order, approver_role, approver_employee_id, status)
    select new.org_id, 'leave', new.id, row_number() over (), v.voter_role::user_role, v.voter_employee_id, 'pending'
    from leave_voters(new.employee_id) v;
  elsif new.status = 'pending' then
    insert into approval_steps (org_id, request_type, request_id, step_order, approver_role, approver_employee_id, status)
    values (new.org_id, 'leave', new.id, 1, 'hr', null, 'pending');
  else
    insert into approval_steps (org_id, request_type, request_id, step_order, approver_role, approver_employee_id, status)
    values (new.org_id, 'leave', new.id, 1, 'hr', null, new.status);
  end if;
  return new;
end;
$$;

drop trigger if exists trg_leave_first_approval on public.leave_requests;
drop trigger if exists trg_leave_z_stage_step on public.leave_requests;
create trigger trg_leave_first_approval after insert on public.leave_requests
  for each row execute function public.create_leave_approval_steps();

-- 5. tell every voter -----------------------------------------------------------------------------------------------
create or replace function public.notify_leave_request_submitted()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_employee_name text;
  v_leave_type_name text;
  v_body text;
begin
  select coalesce(nickname, first_name) || ' ' || last_name into v_employee_name from employees where id = new.employee_id;
  select name_th into v_leave_type_name from leave_types where id = new.leave_type_id;
  v_body := coalesce(v_employee_name, 'พนักงาน') || ' ขอ' || coalesce(v_leave_type_name, 'ลา') || ' ' || new.total_days || ' วัน';

  if new.approval_stage = 'voting' then
    insert into notifications (org_id, profile_id, type, title, body, data, channel)
    select new.org_id, p.id, 'leave_request_submitted',
           'มีคำขอลารอคุณอนุมัติ (ต้องได้ ' || new.approvals_required || ' เสียง)', v_body,
           jsonb_build_object('leave_request_id', new.id, 'employee_id', new.employee_id, 'stage', 'voting'), 'in_app'
    from leave_voters(new.employee_id) v
    join profiles p on p.employee_id = v.voter_employee_id and p.is_active;
  elsif new.approval_stage = 'manager' then
    insert into notifications (org_id, profile_id, type, title, body, data, channel)
    select new.org_id, p.id, 'leave_request_submitted', 'มีคำขอลารอคุณอนุมัติ (หัวหน้างาน)', v_body,
      jsonb_build_object('leave_request_id', new.id, 'employee_id', new.employee_id, 'stage', 'manager'), 'in_app'
    from profiles p
    where p.employee_id = line_manager_of(new.employee_id) and p.is_active;
  elsif new.approval_stage = 'hr' then
    insert into notifications (org_id, profile_id, type, title, body, data, channel)
    select new.org_id, p.id, 'leave_request_submitted', 'มีคำขอลาใหม่รออนุมัติ', v_body,
      jsonb_build_object('leave_request_id', new.id, 'employee_id', new.employee_id, 'stage', 'hr'), 'in_app'
    from profiles p
    where p.org_id = new.org_id and p.role in ('hr', 'super_admin') and p.is_active;
  end if;
  return new;
end;
$$;

-- 6. finalize may be reached by a line manager's deciding vote -----------------------------------------------------
do $mig$
declare
  v_def text;
  v_old text := $q$  if not (is_admin_or_hr() or is_manager_of(v_employee_id)) then$q$;
  v_new text := $q$  if not (is_admin_or_hr() or is_manager_of(v_employee_id) or coalesce(current_setting('app.leave_quorum', true), '') = 'true') then$q$;
begin
  v_def := pg_get_functiondef('public.finalize_leave_request_internal'::regproc);
  if position(v_old in v_def) = 0 then raise exception 'finalize_leave_request_internal: expected text not found'; end if;
  execute replace(v_def, v_old, v_new);
end
$mig$;

-- 7. deciding -------------------------------------------------------------------------------------------------------
create or replace function public.decide_leave_request(p_request_id uuid, p_decision text, p_comment text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_req leave_requests%rowtype;
  v_me uuid := current_employee_id();
  v_step approval_steps%rowtype;
  v_total int;
  v_yes int;
  v_no int;
  v_required int;
  v_employee_name text;
  v_manager_name text;
  v_my_name text;
  v_leave_type_name text;
  v_body text;
begin
  if p_decision not in ('approved', 'rejected') then
    raise exception 'INVALID_DECISION';
  end if;

  select * into v_req from leave_requests where id = p_request_id and org_id = current_org_id() for update;
  if v_req.id is null then
    raise exception 'NOT_FOUND';
  end if;
  if v_req.status <> 'pending' then
    raise exception 'คำขอนี้ถูกดำเนินการไปแล้ว';
  end if;

  -- vote (2 of 3) ---------------------------------------------------------------------------------------------
  if v_req.approval_stage = 'voting' then
    select * into v_step from approval_steps
      where request_type = 'leave' and request_id = p_request_id and approver_employee_id = v_me and status = 'pending'
      order by step_order limit 1;
    if v_step.id is null then
      if exists (select 1 from approval_steps where request_type = 'leave' and request_id = p_request_id and approver_employee_id = v_me) then
        raise exception 'คุณลงความเห็นคำขอนี้ไปแล้ว';
      end if;
      raise exception 'คุณไม่ได้เป็นผู้อนุมัติคำขอนี้';
    end if;

    update approval_steps set status = p_decision::approval_status, comment = p_comment, acted_at = now()
      where id = v_step.id;
    if v_step.approver_role = 'manager' then
      update leave_requests set manager_decided_by = v_me, manager_decided_at = now(),
                                manager_decision = p_decision, manager_comment = p_comment
        where id = p_request_id;
    end if;

    select count(*) filter (where status <> 'cancelled'), count(*) filter (where status = 'approved'), count(*) filter (where status = 'rejected')
      into v_total, v_yes, v_no
      from approval_steps where request_type = 'leave' and request_id = p_request_id;
    v_required := coalesce(v_req.approvals_required, least(2, v_total));
    update leave_requests set approvals_given = v_yes, rejections_given = v_no where id = p_request_id;

    if v_yes >= v_required or v_no > v_total - v_required then
      update approval_steps
        set status = 'cancelled', acted_at = now(),
            comment = case when v_yes >= v_required then 'ไม่ต้องลงความเห็น: อนุมัติครบ ' || v_required || ' เสียงแล้ว'
                           else 'ไม่ต้องลงความเห็น: ไม่อนุมัติแล้ว' end
        where request_type = 'leave' and request_id = p_request_id and status = 'pending';
      perform set_config('app.leave_quorum', 'true', true);
      perform finalize_leave_request_internal(p_request_id, case when v_yes >= v_required then 'approved' else 'rejected' end, p_comment);
      perform set_config('app.leave_quorum', '', true);
      return;
    end if;

    -- still open: tell the employee how far it got
    select coalesce(nickname, first_name) into v_my_name from employees where id = v_me;
    select name_th into v_leave_type_name from leave_types where id = v_req.leave_type_id;
    insert into notifications (org_id, profile_id, type, title, body, data, channel)
    select v_req.org_id, p.id, 'leave_request_decided',
           case when p_decision = 'approved' then coalesce(v_my_name, 'ผู้อนุมัติ') || ' อนุมัติคำขอลาแล้ว (' || v_yes || '/' || v_required || ')'
                else coalesce(v_my_name, 'ผู้อนุมัติ') || ' ไม่อนุมัติคำขอลา (' || v_yes || '/' || v_required || ' อนุมัติ)' end,
           coalesce(v_leave_type_name, 'คำขอลา') || ' ' || v_req.total_days || ' วัน · รอผู้อนุมัติอีกคน',
           jsonb_build_object('leave_request_id', p_request_id, 'stage', 'voting'), 'in_app'
    from profiles p where p.employee_id = v_req.employee_id and p.is_active;
    return;
  end if;

  -- single HR decision (leave entered by HR for someone else, or no approver found) -------------------------------
  if is_admin_or_hr() then
    if v_req.approval_stage = 'manager' then
      update approval_steps
        set status = 'cancelled', comment = 'HR/แอดมินดำเนินการแทนหัวหน้า', acted_at = now()
        where request_type = 'leave' and request_id = p_request_id and step_order = 1 and status = 'pending';
      insert into approval_steps (org_id, request_type, request_id, step_order, approver_role, status)
      values (v_req.org_id, 'leave', p_request_id, 2, 'hr', 'pending');
    end if;
    perform finalize_leave_request_internal(p_request_id, p_decision, p_comment);
    return;
  end if;

  -- legacy two-step requests (none left after this migration, kept for safety) -------------------------------------
  if not is_line_manager_of(v_req.employee_id) then
    raise exception 'FORBIDDEN';
  end if;
  if v_req.approval_stage <> 'manager' then
    raise exception 'คำขอนี้ผ่านขั้นหัวหน้าไปแล้ว รอ HR อนุมัติ';
  end if;

  update approval_steps
    set status = p_decision::approval_status, comment = p_comment, acted_at = now(), approver_employee_id = v_me
    where request_type = 'leave' and request_id = p_request_id and step_order = 1 and status = 'pending';

  if p_decision = 'rejected' then
    update leave_requests
      set status = 'rejected', manager_decided_by = v_me, manager_decided_at = now(),
          manager_decision = 'rejected', manager_comment = p_comment
      where id = p_request_id;
    return;
  end if;

  update leave_requests
    set approval_stage = 'hr', manager_decided_by = v_me, manager_decided_at = now(),
        manager_decision = 'approved', manager_comment = p_comment
    where id = p_request_id;

  insert into approval_steps (org_id, request_type, request_id, step_order, approver_role, status)
  values (v_req.org_id, 'leave', p_request_id, 2, 'hr', 'pending');

  select coalesce(nickname, first_name) || ' ' || last_name into v_employee_name from employees where id = v_req.employee_id;
  select coalesce(nickname, first_name) into v_manager_name from employees where id = v_me;
  select name_th into v_leave_type_name from leave_types where id = v_req.leave_type_id;
  v_body := coalesce(v_employee_name, 'พนักงาน') || ' ขอ' || coalesce(v_leave_type_name, 'ลา') || ' ' || v_req.total_days
    || ' วัน — หัวหน้า (' || coalesce(v_manager_name, '-') || ') อนุมัติแล้ว';
  insert into notifications (org_id, profile_id, type, title, body, data, channel)
  select v_req.org_id, p.id, 'leave_request_submitted', 'คำขอลารอ HR อนุมัติ (หัวหน้าอนุมัติแล้ว)', v_body,
    jsonb_build_object('leave_request_id', p_request_id, 'employee_id', v_req.employee_id, 'stage', 'hr'), 'in_app'
  from profiles p
  where p.org_id = v_req.org_id and p.role in ('hr', 'super_admin') and p.is_active;
end;
$$;

-- 8. line managers' queue: requests still waiting on THEIR vote --------------------------------------------------------
create or replace function public.get_manager_leave_queue()
returns table(id uuid, employee_code text, employee_name text, nickname text, leave_type_name text, start_date date, end_date date,
              unit text, start_time time, end_time time, total_days numeric, reason text, created_at timestamptz)
language sql
stable
security definer
set search_path = public
as $$
  select l.id, e.employee_code, e.first_name || ' ' || e.last_name, e.nickname, t.name_th,
         l.start_date, l.end_date, l.unit::text, l.start_time, l.end_time, l.total_days, l.reason, l.created_at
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
    order by l.created_at;
$$;

-- 9. move the requests that are pending now onto the vote ---------------------------------------------------------------
do $mig$
declare
  r record;
  v_voters int;
  v_name text;
  v_type text;
begin
  for r in select * from leave_requests where status = 'pending' and approval_stage in ('manager', 'hr')
             and not exists (select 1 from approval_steps s where s.request_type = 'leave' and s.request_id = leave_requests.id and s.status <> 'pending')
  loop
    select count(*) into v_voters from leave_voters(r.employee_id);
    continue when v_voters = 0;
    delete from approval_steps where request_type = 'leave' and request_id = r.id and status = 'pending';
    update leave_requests set approval_stage = 'voting', approvals_required = least(2, v_voters), approvals_given = 0, rejections_given = 0
      where id = r.id;
    insert into approval_steps (org_id, request_type, request_id, step_order, approver_role, approver_employee_id, status)
    select r.org_id, 'leave', r.id, row_number() over (), v.voter_role::user_role, v.voter_employee_id, 'pending'
    from leave_voters(r.employee_id) v;

    -- the manager was already told; HR and the super admin are new voters on it
    select coalesce(nickname, first_name) || ' ' || last_name into v_name from employees where id = r.employee_id;
    select name_th into v_type from leave_types where id = r.leave_type_id;
    insert into notifications (org_id, profile_id, type, title, body, data, channel)
    select r.org_id, p.id, 'leave_request_submitted', 'มีคำขอลารอคุณอนุมัติ (ต้องได้ ' || least(2, v_voters) || ' เสียง)',
           coalesce(v_name, 'พนักงาน') || ' ขอ' || coalesce(v_type, 'ลา') || ' ' || r.total_days || ' วัน',
           jsonb_build_object('leave_request_id', r.id, 'employee_id', r.employee_id, 'stage', 'voting'), 'in_app'
    from leave_voters(r.employee_id) v
    join profiles p on p.employee_id = v.voter_employee_id and p.is_active
    where v.voter_role <> 'manager';
  end loop;
end
$mig$;

grant execute on function public.leave_voters(uuid) to authenticated;
