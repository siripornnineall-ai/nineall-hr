-- While กาหลง (90043) is away (owner 2026-12-22), follow-up to 0186:
--  1. Leave: only กาหลง's direct reports (ไอซ์, นานะ, แนน 90033) and น้ำฝน keep the override; everyone further down
--     goes back to the normal approvers (their own line manager — ไอซ์, แนน, น้ำฝน — + HR + super admin).
--  2. OT: everyone under กาหลง (any depth, except น้ำฝน) can have their OT approved by น้ำฝน, besides HR and the
--     super admin (who could already approve any OT). employees.ot_approver_id names that person.
--  3. Task board: น้ำฝน is the head of การตลาด (approves the cards) instead of กาหลง.
-- Undo when กาหลง is back:
--   update employees set leave_approver_ids = null, leave_approver_note = null where leave_approver_note = 'acting:กาหลง';
--   update employees set ot_approver_id = null where ot_approver_note = 'acting:กาหลง';
--   update departments set head_employee_id = <กาหลง> where name = 'การตลาด';

-- 1. leave scope -------------------------------------------------------------------------------------------------
do $mig$
declare
  v_ting uuid := (select id from employees where employee_code = '90043' and deleted_at is null);
  v_namfon uuid := (select id from employees where employee_code = '90014' and deleted_at is null);
  r record;
  v_missing uuid;
  v_step uuid;
begin
  update employees set leave_approver_ids = null, leave_approver_note = null
   where leave_approver_note = 'acting:กาหลง' and id <> v_namfon
     and manager_employee_id is distinct from v_ting;

  -- pending leave of the people concerned: swap a not-yet-cast vote of someone who is no longer an approver
  for r in select l.id, l.employee_id from leave_requests l
           where l.status = 'pending' and l.approval_stage = 'voting'
  loop
    for v_missing in select v.voter_employee_id from leave_voters(r.employee_id) v
                     where not exists (select 1 from approval_steps s where s.request_type = 'leave' and s.request_id = r.id and s.approver_employee_id = v.voter_employee_id)
    loop
      v_step := null;
      select s.id into v_step from approval_steps s
        where s.request_type = 'leave' and s.request_id = r.id and s.status = 'pending'
          and s.approver_employee_id not in (select voter_employee_id from leave_voters(r.employee_id))
        order by s.step_order limit 1;
      exit when v_step is null;
      update approval_steps set approver_employee_id = v_missing, approver_role = 'manager' where id = v_step;
    end loop;
  end loop;
end
$mig$;

-- 2. OT approver override ---------------------------------------------------------------------------------------
alter table public.employees add column if not exists ot_approver_id uuid references public.employees(id) on delete set null;
alter table public.employees add column if not exists ot_approver_note text;

create or replace function public.create_first_approval_step()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_manager_id uuid;
  v_request_type text;
begin
  v_request_type := TG_ARGV[0];

  select coalesce(t.manager_employee_id, e.manager_employee_id)
    into v_manager_id
    from employees e
    left join teams t on t.id = e.team_id
    where e.id = new.employee_id;

  if v_request_type = 'overtime' then
    v_manager_id := coalesce((select ot_approver_id from employees where id = new.employee_id), v_manager_id);
  end if;

  insert into approval_steps (org_id, request_type, request_id, step_order, approver_role, approver_employee_id, status)
  values (new.org_id, v_request_type, new.id, 1, 'manager', v_manager_id, 'pending');

  return new;
end;
$$;

-- OT waiting on me (the approver named on the step) — employees cannot read other people's OT rows directly
create or replace function public.get_my_ot_approval_queue()
returns table(id uuid, employee_code text, employee_name text, nickname text, work_date date, start_time time, end_time time,
              requested_hours numeric, rate_multiplier numeric, reason text, task_description text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select o.id, e.employee_code, e.first_name || ' ' || e.last_name, e.nickname, o.work_date, o.start_time, o.end_time,
         o.requested_hours, o.rate_multiplier, o.reason, o.task_description, o.created_at
  from overtime_requests o
  join employees e on e.id = o.employee_id
  where o.org_id = current_org_id() and o.status = 'pending'
    and current_employee_id() is not null
    and exists (select 1 from approval_steps s where s.request_type = 'overtime' and s.request_id = o.id
                and s.status = 'pending' and s.approver_employee_id = current_employee_id())
  order by o.work_date, o.created_at;
$$;

create or replace function public.is_ot_approver()
returns boolean language sql stable security definer set search_path = public as $$
  select current_employee_id() is not null
     and exists (select 1 from employees where ot_approver_id = current_employee_id() and deleted_at is null);
$$;

grant execute on function public.get_my_ot_approval_queue() to authenticated;
grant execute on function public.is_ot_approver() to authenticated;

do $mig$
declare
  v_ting uuid := (select id from employees where employee_code = '90043' and deleted_at is null);
  v_namfon uuid := (select id from employees where employee_code = '90014' and deleted_at is null);
begin
  with recursive tree as (
    select id from employees where manager_employee_id = v_ting and deleted_at is null
    union
    select e.id from employees e join tree t on e.manager_employee_id = t.id where e.deleted_at is null
  )
  update employees set ot_approver_id = v_namfon, ot_approver_note = 'acting:กาหลง'
   where id in (select id from tree) and id <> v_namfon;

  -- OT already waiting: the pending step goes to น้ำฝน
  update approval_steps s set approver_employee_id = v_namfon
    from overtime_requests o join employees e on e.id = o.employee_id
   where s.request_type = 'overtime' and s.request_id = o.id and s.status = 'pending'
     and o.status = 'pending' and e.ot_approver_note = 'acting:กาหลง';

  -- 3. task board head of การตลาด
  update departments set head_employee_id = v_namfon
   where name = 'การตลาด' and head_employee_id = v_ting;
end
$mig$;
