-- employees.chart_tag + get_employee_chart_tags() were added on 2026-12-22 for a "ทดลองการเป็นหัวหน้า" tag on the org
-- chart; the owner cancelled the tag the same day, so the tags were cleared and the apps do not show it.
-- The column and function stay in production (unused).
alter table public.employees add column if not exists chart_tag text;
update public.employees set chart_tag = null where chart_tag = 'ทดลองการเป็นหัวหน้า';
