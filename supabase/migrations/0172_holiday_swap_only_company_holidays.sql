-- Owner 2026-12-02: a public-holiday swap can only be made for a holiday the company has announced (company_holidays).
-- Enforced on new requests and when the holiday date is changed; existing rows are untouched.
create or replace function public.guard_holiday_swap_date()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.holiday_date is distinct from old.holiday_date then
    if not exists (select 1 from company_holidays h where h.org_id = new.org_id and h.holiday_date = new.holiday_date) then
      raise exception 'สลับได้เฉพาะวันหยุดนักขัตฤกษ์ที่บริษัทประกาศไว้เท่านั้น';
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists trg_guard_holiday_swap_date on public.holiday_swap_requests;
create trigger trg_guard_holiday_swap_date before insert or update on public.holiday_swap_requests
  for each row execute function public.guard_holiday_swap_date();
