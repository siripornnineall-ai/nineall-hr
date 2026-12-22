-- Executives do not use the leave quota (owner 2026-12-22): ทีม 90012, นัน 90016, นุช 90019, ตี่ 90053.
-- employees.leave_exempt = true: no sick / personal / vacation entitlement from the daily job, no pool rebalancing,
-- no prior-year deduction; this year's balances closed (entitlement = used + pending). Approver roles unchanged.
-- Applied to production; the three functions were patched in place ("and not e.leave_exempt").
alter table public.employees add column if not exists leave_exempt boolean not null default false;
update public.employees set leave_exempt = true
 where employee_code in ('90012', '90016', '90019', '90053') and deleted_at is null;
