-- Switched on 2026-12-22 once the employee app with the delegate picker was live (see 0195).
drop trigger if exists trg_leave_requests_a_delegate on public.leave_requests;
create trigger trg_leave_requests_a_delegate before insert on public.leave_requests
  for each row execute function public.require_leave_delegate();
