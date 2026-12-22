-- Leave notifications name the employee as "ชื่อ นามสกุล (ชื่อเล่น)" (owner 2026-12-22), like the leave screens.
-- Applied to production by rewriting the name expression in these functions in place.
do $mig$
declare
  f text;
  v_def text;
  v_old text := $q$coalesce(nickname, first_name) || ' ' || last_name$q$;
  v_new text := $q$first_name || ' ' || last_name || coalesce(' (' || nullif(nickname, '') || ')', '')$q$;
begin
  foreach f in array array['notify_leave_request_submitted', 'decide_leave_request', 'void_expired_leave_requests'] loop
    v_def := pg_get_functiondef((select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = f));
    if position(v_old in v_def) = 0 then raise exception '%: expected text not found', f; end if;
    execute replace(v_def, v_old, v_new);
  end loop;
end
$mig$;
revoke all on function public.void_expired_leave_requests() from public, anon, authenticated;
