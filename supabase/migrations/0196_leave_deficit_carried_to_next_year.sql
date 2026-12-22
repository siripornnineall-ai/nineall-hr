-- Leave used beyond the pool in one year comes off the next year's pool (owner 2026-12-22).
-- deficit = days the ลากิจ + ลาพักร้อน pool of the previous year was overdrawn (entitled - used - pending < 0).
-- It is taken from the new year's ลากิจ first, then ลาพักร้อน (which can go negative). leave_balances.deducted_days
-- records how much was taken from each row, so screens can say why. The daily entitlement job applies it.

alter table public.leave_balances add column if not exists deducted_days numeric not null default 0;

create or replace function public.apply_prior_year_leave_deficit(p_year int, p_employee_id uuid default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  v_p uuid; v_v uuid;
  v_deficit numeric; v_base_p numeric; v_base_v numeric; v_from_p numeric;
begin
  for r in select e.id, e.org_id, e.hire_date from employees e
           where e.deleted_at is null and e.employment_status in ('active', 'probation')
             and (p_employee_id is null or e.id = p_employee_id)
  loop
    select id into v_p from leave_types where org_id = r.org_id and code = 'PERSONAL' limit 1;
    select id into v_v from leave_types where org_id = r.org_id and code = 'VACATION' limit 1;
    continue when v_p is null or v_v is null;

    select greatest(0, -coalesce(sum(b.entitled_days - b.used_days - b.pending_days), 0)) into v_deficit
      from leave_balances b where b.employee_id = r.id and b.year = p_year - 1 and b.leave_type_id in (v_p, v_v);

    v_base_p := leave_entitlement_days('PERSONAL', r.hire_date, greatest(make_date(p_year, 1, 1), least(make_date(p_year, 12, 31), (now() at time zone 'Asia/Bangkok')::date)));
    v_base_v := leave_entitlement_days('VACATION', r.hire_date, greatest(make_date(p_year, 1, 1), least(make_date(p_year, 12, 31), (now() at time zone 'Asia/Bangkok')::date)));
    v_from_p := least(v_base_p, v_deficit);

    if v_deficit > 0 then
      insert into leave_balances (employee_id, leave_type_id, year, entitled_days, used_days, pending_days)
      values (r.id, v_p, p_year, 0, 0, 0), (r.id, v_v, p_year, 0, 0, 0)
      on conflict (employee_id, leave_type_id, year) do nothing;
    end if;

    update leave_balances set entitled_days = v_base_p - v_from_p, deducted_days = v_from_p
     where employee_id = r.id and leave_type_id = v_p and year = p_year
       and (entitled_days, deducted_days) is distinct from (v_base_p - v_from_p, v_from_p)
       and (v_deficit > 0 or deducted_days <> 0);
    update leave_balances set entitled_days = v_base_v - (v_deficit - v_from_p), deducted_days = v_deficit - v_from_p
     where employee_id = r.id and leave_type_id = v_v and year = p_year
       and (entitled_days, deducted_days) is distinct from (v_base_v - (v_deficit - v_from_p), v_deficit - v_from_p)
       and (v_deficit > 0 or deducted_days <> 0);

    if v_deficit > 0 then
      perform rebalance_personal_vacation(r.id, p_year);
    end if;
  end loop;
end;
$$;

revoke all on function public.apply_prior_year_leave_deficit(int, uuid) from public, anon, authenticated;

-- the daily entitlement job applies it after writing the year's entitlements
do $mig$
declare v_def text;
begin
  v_def := pg_get_functiondef('public.sync_leave_entitlements'::regproc);
  if position('apply_prior_year_leave_deficit' in v_def) = 0 then
    if position('  perform rebalance_personal_vacation(e.id, v_year) from employees e' in v_def) = 0 then
      raise exception 'sync_leave_entitlements: expected text not found';
    end if;
    v_def := replace(v_def, '  perform rebalance_personal_vacation(e.id, v_year) from employees e',
      '  perform apply_prior_year_leave_deficit(v_year, p_employee_id);
  perform rebalance_personal_vacation(e.id, v_year) from employees e');
    execute v_def;
  end if;
end
$mig$;
