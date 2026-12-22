-- A short tag shown on a person's org chart card (owner 2026-12-22): น้ำฝน (90014) and นัท (90020) are trying out
-- the head role. Remove a tag with: update employees set chart_tag = null where employee_code = '...';

alter table public.employees add column if not exists chart_tag text;

update public.employees set chart_tag = 'ทดลองการเป็นหัวหน้า'
 where employee_code in ('90014', '90020') and deleted_at is null;

-- employees cannot read other employees' rows; the employee app reads the tags through this
create or replace function public.get_employee_chart_tags()
returns table(employee_id uuid, chart_tag text)
language sql stable security definer set search_path = public as $$
  select e.id, e.chart_tag from employees e
  where e.org_id = current_org_id() and e.chart_tag is not null and e.deleted_at is null;
$$;
grant execute on function public.get_employee_chart_tags() to authenticated;
