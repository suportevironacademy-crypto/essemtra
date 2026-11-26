-- Brevo credentials stored in Supabase Vault, accessible only to service_role.
create extension if not exists supabase_vault with schema vault;
create or replace function public.vyron_brevo_credential(action text, new_key text default null)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare sid uuid; current_key text;
begin
  if action not in ('status','read','save') then raise exception 'Invalid action'; end if;
  select id, decrypted_secret into sid, current_key from vault.decrypted_secrets
  where name = 'vyron_brevo_api_key' limit 1;
  if action = 'status' then
    return jsonb_build_object('configured',sid is not null);
  elsif action = 'read' then
    return jsonb_build_object('key',current_key);
  end if;
  if new_key is null or length(new_key)<12 or length(new_key)>512 then
    raise exception 'Invalid API key';
  end if;
  if sid is null then
    perform vault.create_secret(new_key,'vyron_brevo_api_key','Vyron Academy Brevo REST API');
  else
    perform vault.update_secret(sid,new_key);
  end if;
  return jsonb_build_object('configured',true);
end;
$$;
revoke all on function public.vyron_brevo_credential(text,text) from public, anon, authenticated;
grant execute on function public.vyron_brevo_credential(text,text) to service_role;
