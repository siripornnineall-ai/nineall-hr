-- คะนิ้ง (90031) is a freelancer from 2026-12-22 (owner): no sick / personal / vacation leave. employment_type
-- 'contract' = freelancer (0138): the daily entitlement job gives contract staff nothing. Her HR role and her place
-- as a leave approver are unchanged. Applied to production.
update employees set employment_type = 'contract'
 where employee_code = '90031' and deleted_at is null;

-- 2026: nothing left to take (entitlement = what is already used or pending), no pool overflow
update leave_balances b set entitled_days = b.used_days + b.pending_days, carried_over_days = 0, deducted_days = 0
  from leave_types t, employees e
 where t.id = b.leave_type_id and e.id = b.employee_id and e.employee_code = '90031' and e.deleted_at is null
   and t.code in ('SICK', 'PERSONAL', 'VACATION') and b.year >= 2026;

-- contract staff get no prior-year deduction and no pool rebalancing
-- (apply_prior_year_leave_deficit: "and e.employment_type <> 'contract'";
--  rebalance_personal_vacation: returns early for contract staff) — patched in place in production.

-- Later the same day (owner): freelance from Dec 2026, keep the past. Her 2026 sick / personal entitlements were put
-- back to what she had earned (sick 30, personal 3; used 9 and 5), and 0200 stops new sick / personal / vacation
-- requests from contract staff instead.
