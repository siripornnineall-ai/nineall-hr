-- Leave cut to the legal minimum (owner 2026-12-22, applies to 2026 as well):
--   * ลากิจ 3 days a year (was 6); ลาพักร้อน 6 days after 12 months of service (unchanged); ลาป่วย 30 days (legal floor).
--   * Pro rata in the year someone starts, counting the starting month: started in December -> 1/12 of the year's
--     days (was "months after the hire month", which gave December starters nothing and others one month less).
--     Same for the first year with vacation (counted from the month the 12 months are completed).
--   * ลากิจ and ลาพักร้อน are one pool: whatever is used beyond one comes off the other. The overflow is booked as
--     carried_over_days (+ on the over-used type, - on the other), so the per-type "remaining" every screen already
--     shows stays right, and goes negative when the pool is overdrawn. Nobody used carried_over_days before this.
--   * New requests are checked against the pool.

create or replace function public.leave_entitlement_days(p_code text, p_hire_date date, p_as_of date)
returns numeric
language plpgsql
immutable
set search_path = public
as $$
declare
  m integer;
  v_year int := extract(year from p_as_of)::int;
  v_hire_year int := extract(year from p_hire_date)::int;
  v_hire_month int := extract(month from p_hire_date)::int;
begin
  m := greatest(0, (v_year - v_hire_year) * 12
                   + (extract(month from p_as_of)::int - v_hire_month)
                   - case when extract(day from p_as_of) < extract(day from p_hire_date) then 1 else 0 end);

  if p_code = 'SICK' then
    if v_year = v_hire_year then
      return round(30.0 * (13 - v_hire_month) / 12, 2);
    end if;
    return 30;
  end if;

  if p_code = 'PERSONAL' then
    if v_year = v_hire_year then
      return round(3.0 * (13 - v_hire_month) / 12, 2);
    end if;
    return 3;
  end if;

  -- VACATION: nothing before 12 completed months; 6 days a year, pro rata in the year the 12 months complete
  if m < 12 then
    return 0;
  end if;
  if v_year = v_hire_year + 1 then
    return round(6.0 * (13 - v_hire_month) / 12, 2);
  end if;
  return 6;
end;
$$;

-- book the personal / vacation overflow on carried_over_days
create or replace function public.rebalance_personal_vacation(p_employee_id uuid, p_year int)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_org uuid := (select org_id from employees where id = p_employee_id);
  v_p uuid := (select id from leave_types where org_id = v_org and code = 'PERSONAL' limit 1);
  v_v uuid := (select id from leave_types where org_id = v_org and code = 'VACATION' limit 1);
  pe numeric; pu numeric; ve numeric; vu numeric; t numeric;
begin
  if v_p is null or v_v is null then return; end if;
  select coalesce(entitled_days, 0), coalesce(used_days + pending_days, 0) into pe, pu
    from leave_balances where employee_id = p_employee_id and leave_type_id = v_p and year = p_year;
  select coalesce(entitled_days, 0), coalesce(used_days + pending_days, 0) into ve, vu
    from leave_balances where employee_id = p_employee_id and leave_type_id = v_v and year = p_year;
  pe := coalesce(pe, 0); pu := coalesce(pu, 0); ve := coalesce(ve, 0); vu := coalesce(vu, 0);

  t := case when pu > pe then pu - pe when vu > ve then -(vu - ve) else 0 end;

  if t <> 0 then
    insert into leave_balances (employee_id, leave_type_id, year, entitled_days, used_days, pending_days)
    values (p_employee_id, v_p, p_year, 0, 0, 0), (p_employee_id, v_v, p_year, 0, 0, 0)
    on conflict (employee_id, leave_type_id, year) do nothing;
  end if;
  update leave_balances set carried_over_days = t
   where employee_id = p_employee_id and leave_type_id = v_p and year = p_year and carried_over_days is distinct from t;
  update leave_balances set carried_over_days = -t
   where employee_id = p_employee_id and leave_type_id = v_v and year = p_year and carried_over_days is distinct from -t;
end;
$$;

-- every recount rebalances the pool
do $mig$
declare v_def text;
begin
  v_def := pg_get_functiondef('public.recompute_leave_balance'::regproc);
  if position('rebalance_personal_vacation' in v_def) = 0 then
    v_def := regexp_replace(v_def, 'end;\s*\$function\$\s*$',
      E'  perform rebalance_personal_vacation(p_employee_id, p_year);\nend;\n$function$\n');
    execute v_def;
  end if;
end
$mig$;

-- check new personal / vacation requests against the pool
create or replace function public.validate_and_reserve_leave_balance()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_year int;
  v_available numeric;
  v_leave_code text;
begin
  select code into v_leave_code from leave_types where id = new.leave_type_id;
  if v_leave_code in ('WFH', 'OFFSITE') then
    return new;
  end if;

  v_year := extract(year from new.start_date);

  insert into leave_balances (employee_id, leave_type_id, year, entitled_days, used_days, pending_days)
  values (new.employee_id, new.leave_type_id, v_year, 0, 0, 0)
  on conflict (employee_id, leave_type_id, year) do nothing;

  if v_leave_code in ('PERSONAL', 'VACATION') then
    select sum(b.entitled_days - b.used_days - b.pending_days) into v_available
      from leave_balances b join leave_types t on t.id = b.leave_type_id
     where b.employee_id = new.employee_id and b.year = v_year and t.code in ('PERSONAL', 'VACATION');
  else
    select (entitled_days + carried_over_days - used_days - pending_days) into v_available
      from leave_balances
     where employee_id = new.employee_id and leave_type_id = new.leave_type_id and year = v_year
       for update;
  end if;

  if v_available is not null and v_available < new.total_days and new.status = 'pending' then
    raise exception 'INSUFFICIENT_LEAVE_BALANCE: available % days, requested % days', v_available, new.total_days;
  end if;

  update leave_balances
     set pending_days = pending_days + new.total_days
   where employee_id = new.employee_id and leave_type_id = new.leave_type_id and year = v_year;

  return new;
end;
$$;

-- apply to this year now
select public.sync_leave_entitlements(null);
do $mig$
declare r record;
begin
  for r in select distinct b.employee_id, b.year from leave_balances b join leave_types t on t.id = b.leave_type_id
           where t.code in ('PERSONAL', 'VACATION') and b.year >= 2026
  loop
    perform recompute_leave_balance(r.employee_id, (select id from leave_types where code = 'PERSONAL' and org_id = (select org_id from employees where id = r.employee_id) limit 1), r.year);
  end loop;
end
$mig$;

update public.leave_policies p set days_per_year = 3
  from leave_types t where t.id = p.leave_type_id and t.code = 'PERSONAL' and (p.end_date is null or p.end_date >= current_date);

-- the daily entitlement job also rebalances the pool (applied as 0194b)
do $mig$
declare v_def text;
begin
  v_def := pg_get_functiondef('public.sync_leave_entitlements'::regproc);
  if position('rebalance_personal_vacation' in v_def) = 0 then
    if position('  return v_count;' in v_def) = 0 then raise exception 'sync_leave_entitlements: expected text not found'; end if;
    v_def := replace(v_def, '  return v_count;',
      '  perform rebalance_personal_vacation(e.id, v_year) from employees e
   where e.deleted_at is null and e.employment_status in (''active'', ''probation'')
     and (p_employee_id is null or e.id = p_employee_id);

  return v_count;');
    execute v_def;
  end if;
end
$mig$;
