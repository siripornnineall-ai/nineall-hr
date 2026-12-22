-- Team-specific leave approvers (owner 2026-12-22). A team can name its own leave approvers; the members of that team
-- (except the approvers themselves) then vote 2-of-N among those people instead of line manager + HR + super admin.
-- First use: ทีมแพ็ค (หนู, น้ำ, รส) -> ตี่ + นัท (team head) + จิรนันท์. นัท's own leave keeps the normal approvers.

alter table public.teams add column if not exists leave_approver_ids uuid[];

create or replace function public.leave_voters(p_employee_id uuid)
returns table(voter_employee_id uuid, voter_role text)
language plpgsql stable security definer set search_path = public as $$
declare
  v_custom uuid[];
begin
  select t.leave_approver_ids into v_custom
    from employees e join teams t on t.id = e.team_id and t.deleted_at is null
    where e.id = p_employee_id;

  if coalesce(array_length(v_custom, 1), 0) > 0 and not (p_employee_id = any (v_custom)) then
    return query
      select a.id, case when bool_or(p.role = 'super_admin') then 'super_admin' when bool_or(p.role = 'hr') then 'hr' else 'manager' end
      from unnest(v_custom) with ordinality as a(id, ord)
      join profiles p on p.employee_id = a.id and p.is_active
      where a.id <> p_employee_id
      group by a.id, a.ord
      order by a.ord;
    return;
  end if;

  return query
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
    select v.id, v.role from (select id, role from mgr union all select id, role from admins) v
    where v.id is distinct from p_employee_id
    order by case v.role when 'manager' then 1 when 'hr' then 2 else 3 end, v.id;
end;
$$;

update public.teams
   set leave_approver_ids = array[
     (select id from employees where employee_code = '90053'),  -- ตี่
     (select id from employees where employee_code = '90020'),  -- นัท
     (select employee_id from profiles where role = 'super_admin' and is_active and employee_id is not null limit 1)  -- จิรนันท์
   ]
 where name = 'ทีมแพ็ค' and deleted_at is null;

-- requests still pending for the team: swap a not-yet-cast vote of someone who is no longer an approver for the
-- approver who is missing
do $mig$
declare
  r record;
  v_missing uuid;
  v_step uuid;
begin
  for r in select l.id, l.employee_id from leave_requests l join employees e on e.id = l.employee_id join teams t on t.id = e.team_id
           where l.status = 'pending' and l.approval_stage = 'voting' and t.name = 'ทีมแพ็ค' and t.deleted_at is null
  loop
    for v_missing in select v.voter_employee_id from leave_voters(r.employee_id) v
                     where not exists (select 1 from approval_steps s where s.request_type = 'leave' and s.request_id = r.id and s.approver_employee_id = v.voter_employee_id)
    loop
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
