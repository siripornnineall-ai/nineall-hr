-- Acting head shown on the org chart (owner 2026-12-22). The chart's structure is unchanged; a person who is away
-- names who acts for them, and the chart labels both cards and shows the acting head as the head of that team.
--   กาหลง (90043): on indefinite unpaid leave -> น้ำฝน (90014) acts as head of her whole team.
-- Undo when กาหลง is back: update employees set acting_head_id = null, acting_note = null where employee_code = '90043';

alter table public.employees add column if not exists acting_head_id uuid references public.employees(id) on delete set null;
alter table public.employees add column if not exists acting_note text;

update public.employees
   set acting_head_id = (select id from employees where employee_code = '90014' and deleted_at is null),
       acting_note = 'ลาพักไม่รับค่าจ้าง (ยังไม่มีกำหนดกลับ)'
 where employee_code = '90043' and deleted_at is null;

-- the employee app reads the chart through security-definer RPCs; this one adds who is acting for whom
create or replace function public.get_acting_heads()
returns table(employee_id uuid, acting_head_id uuid, acting_note text)
language sql stable security definer set search_path = public as $$
  select e.id, e.acting_head_id, e.acting_note
  from employees e
  where e.org_id = current_org_id() and e.acting_head_id is not null and e.deleted_at is null;
$$;
grant execute on function public.get_acting_heads() to authenticated;
