-- A new account may register as a student or teacher, never as an administrator.
-- Freeze the original public registration choice in server-managed app metadata.
create or replace function private.set_academy_signup_area()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  new.raw_app_meta_data := coalesce(new.raw_app_meta_data, '{}'::jsonb)
    || jsonb_build_object('academy_signup_area',
      case when new.raw_user_meta_data->>'academy_signup_area' = 'professor'
        then 'professor' else 'aluno' end);
  return new;
end;
$$;
revoke all on function private.set_academy_signup_area() from public, anon, authenticated;
create trigger set_academy_signup_area
before insert on auth.users
for each row execute function private.set_academy_signup_area();
