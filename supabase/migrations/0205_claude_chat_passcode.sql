-- Owner 2026-12-28: Claude must ask for a 6-character passcode in chat before any OT or payroll work.
-- Only a bcrypt hash is stored. The schema is outside the API-exposed ones and closed to app roles, so neither app can reach it.
-- This gates Claude's chat work only; it does not lock the OT/Payroll pages.
--   check: select claude_private.check_passcode('<code>');            -- ok | wrong | locked | not_set
--   set:   select claude_private.set_passcode('<new>', '<current>');  -- ok | bad_format | wrong | locked (current is not needed the first time)
-- 5 wrong codes in a row lock it for 15 minutes.

create schema claude_private;
revoke all on schema claude_private from public, anon, authenticated, service_role;

create table claude_private.passcode (
  id boolean primary key default true check (id),
  code_hash text not null,
  failed_attempts int not null default 0,
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);
alter table claude_private.passcode enable row level security;
revoke all on claude_private.passcode from public, anon, authenticated, service_role;

create function claude_private.check_passcode(p_code text)
returns text
language plpgsql
set search_path to ''
as $$
declare
  v claude_private.passcode;
begin
  select * into v from claude_private.passcode for update;
  if not found then return 'not_set'; end if;
  if v.locked_until > now() then return 'locked'; end if;

  if v.code_hash = extensions.crypt(coalesce(p_code, ''), v.code_hash) then
    update claude_private.passcode set failed_attempts = 0, locked_until = null where id;
    return 'ok';
  end if;

  if v.failed_attempts + 1 >= 5 then
    update claude_private.passcode set failed_attempts = 0, locked_until = now() + interval '15 minutes' where id;
    return 'locked';
  end if;
  update claude_private.passcode set failed_attempts = v.failed_attempts + 1 where id;
  return 'wrong';
end;
$$;

create function claude_private.set_passcode(p_new text, p_current text default null)
returns text
language plpgsql
set search_path to ''
as $$
declare
  v_check text;
begin
  if p_new is null or p_new !~ '^[^[:space:]]{6}$' then return 'bad_format'; end if;
  v_check := claude_private.check_passcode(p_current);
  if v_check not in ('ok', 'not_set') then return v_check; end if;

  insert into claude_private.passcode (id, code_hash)
  values (true, extensions.crypt(p_new, extensions.gen_salt('bf', 10)))
  on conflict (id) do update
    set code_hash = excluded.code_hash, failed_attempts = 0, locked_until = null, updated_at = now();
  return 'ok';
end;
$$;

revoke all on function claude_private.check_passcode(text) from public, anon, authenticated, service_role;
revoke all on function claude_private.set_passcode(text, text) from public, anon, authenticated, service_role;
