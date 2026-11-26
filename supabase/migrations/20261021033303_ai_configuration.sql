begin;
create table public.ai_configurations (
 version bigint primary key check(version>0), document jsonb not null check(jsonb_typeof(document)='object'),
 created_by uuid references auth.users(id), created_at timestamptz not null default now()
);
alter table public.ai_configurations enable row level security;
revoke all on public.ai_configurations from public,anon,authenticated;
grant select on public.ai_configurations to authenticated;
grant all on public.ai_configurations to service_role;
create policy ai_config_admin on public.ai_configurations for select to authenticated using(public.has_role(auth.uid(),'admin'));
create table private.ai_config_state(id boolean primary key default true check(id),version bigint not null references public.ai_configurations(version));
create table private.ai_provider_credentials(provider text primary key check(provider in ('lovable','vercel','openai')),source text not null check(source in ('environment','vault','removed')),secret_id uuid);
alter table private.ai_config_state enable row level security;
alter table private.ai_provider_credentials enable row level security;
revoke all on private.ai_config_state,private.ai_provider_credentials from public,anon,authenticated;
grant all on private.ai_config_state,private.ai_provider_credentials to service_role;
insert into public.ai_configurations(version,document) values(1,'{"version":1,"enabled":false,"generation":{"provider":"lovable","model":"","secretConfigured":false},"embeddings":{"provider":"openai","model":"","dimension":0,"secretConfigured":false},"limits":{"globalDailyRequests":0,"userDailyRequests":0,"requestsPerMinute":0,"maxConcurrent":0,"maxInputTokens":0,"maxOutputTokens":0,"dailyBudgetMicros":null,"currency":"USD","maxToolSteps":1},"behavior":{"instructions":"","tone":"acolhedor","formality":"profissional","depth":"equilibrada","language":"pt-BR","allowedTopics":[],"prohibitedTopics":[],"additionalRules":""},"permissions":{"search_lessons":false,"search_materials":false,"generate_exercise":false,"generate_exam":false,"analyze_attempt":false,"analyze_answers":false,"recommend_content":false,"read_student_context":false,"read_progress":false,"read_grades":false,"read_plan":false,"support_chat":false,"create_ticket":false,"create_review":false},"automations":{"onLessonPublished":false,"onLiveEnded":false,"onAttemptSubmitted":false},"autonomy":"manual","temperature":null,"connection":{"status":"untested","testedAt":null,"configVersion":1,"errorCode":null,"structuredOutput":false,"tools":false,"embeddings":false,"temperature":false}}'::jsonb);
insert into private.ai_config_state(id,version) values(true,1);
insert into private.ai_provider_credentials(provider,source) values('lovable','environment'),('vercel','environment'),('openai','environment');

-- Existing environment credentials remain backend references. Explicit removal
-- persists a tombstone, so an old environment variable can never resurrect one.
create function private.ai_assert_admin(p_actor uuid) returns void language plpgsql stable security invoker set search_path='' as $$ begin
 if not exists(select 1 from public.user_roles where user_id=p_actor and role='admin') then raise exception 'FORBIDDEN'; end if;
end $$;
revoke all on function private.ai_assert_admin(uuid) from public,anon,authenticated;
grant execute on function private.ai_assert_admin(uuid) to service_role;

create function public.ai_internal_configuration(p_version bigint default null) returns jsonb
language plpgsql stable security invoker set search_path='' as $$ declare v bigint; d jsonb; c jsonb; begin
 select version into v from private.ai_config_state where id;
 if p_version is not null and p_version<>v then raise exception 'CONFLICT'; end if;
 select document into d from public.ai_configurations where version=v;
 select jsonb_object_agg(provider,jsonb_build_object('source',source,'secretId',secret_id)) into c from private.ai_provider_credentials;
 return jsonb_build_object('document',d,'credentials',c,'vaultAvailable',to_regclass('vault.decrypted_secrets') is not null);
end $$;
revoke all on function public.ai_internal_configuration(bigint) from public,anon,authenticated;
grant execute on function public.ai_internal_configuration(bigint) to service_role;

create function public.ai_save_configuration(p_actor uuid,p_expected bigint,p_document jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare v bigint; old_doc jsonb; new_doc jsonb; connection jsonb; critical boolean;
begin
 perform private.ai_assert_admin(p_actor);
 select version into v from private.ai_config_state where id for update;
 if v<>p_expected then raise exception 'CONFLICT'; end if;
 select document into old_doc from public.ai_configurations where version=v;
 critical:=((old_doc->'generation')-'secretConfigured') is distinct from ((p_document->'generation')-'secretConfigured') or ((old_doc->'embeddings')-'secretConfigured') is distinct from ((p_document->'embeddings')-'secretConfigured') or old_doc->'temperature' is distinct from p_document->'temperature';
 connection:=old_doc->'connection';
 if critical then connection:=jsonb_build_object('status','untested','testedAt',null,'configVersion',v+1,'errorCode',null,'structuredOutput',false,'tools',false,'embeddings',false,'temperature',false);
 else connection:=connection||jsonb_build_object('configVersion',v+1); end if;
 if coalesce((p_document->>'enabled')::boolean,false) and (
 critical or old_doc->'connection'->>'status'<>'ok' or (old_doc->'connection'->>'configVersion')::bigint<>v
 or not coalesce((p_document->'generation'->>'secretConfigured')::boolean,false) or not coalesce((p_document->'embeddings'->>'secretConfigured')::boolean,false)
 or coalesce(p_document->'generation'->>'model','')='' or coalesce(p_document->'embeddings'->>'model','')='' or coalesce((p_document->'embeddings'->>'dimension')::integer,0)<=0
 or exists(select 1 from jsonb_each(p_document->'limits') x where x.key in ('globalDailyRequests','userDailyRequests','requestsPerMinute','maxConcurrent','maxInputTokens','maxOutputTokens') and (x.value#>>'{}')::bigint<=0)) then raise exception 'INVALID_INPUT'; end if;
 new_doc:=p_document||jsonb_build_object('version',v+1,'connection',connection);
 if critical then new_doc:=new_doc||'{"enabled":false}'::jsonb; end if;
 insert into public.ai_configurations(version,document,created_by) values(v+1,new_doc,p_actor);
 update private.ai_config_state set version=v+1 where id;
 insert into public.academy_audit_events(actor_id,operation) values(p_actor,'save_ai_configuration');
 return new_doc;
end $$;
revoke all on function public.ai_save_configuration(uuid,bigint,jsonb) from public,anon,authenticated;
grant execute on function public.ai_save_configuration(uuid,bigint,jsonb) to service_role;

create function public.ai_change_provider_secret(p_actor uuid,p_provider text,p_secret text default null) returns boolean
language plpgsql security invoker set search_path='' as $$
declare v bigint; old_id uuid; new_id uuid; d jsonb;
begin
 perform private.ai_assert_admin(p_actor);
 if p_provider not in ('lovable','vercel','openai') or (p_secret is not null and (length(p_secret) not between 12 and 4096 or p_secret ~ '[\r\n]')) then raise exception 'INVALID_INPUT'; end if;
 if p_secret is not null and to_regclass('vault.decrypted_secrets') is null then raise exception 'PROVIDER_UNAVAILABLE'; end if;
 select version into v from private.ai_config_state where id for update;
 select secret_id into old_id from private.ai_provider_credentials where provider=p_provider for update;
 if p_secret is not null then select vault.create_secret(p_secret,'vyron-ai-'||p_provider||'-'||gen_random_uuid()::text,'Vyron AI backend credential') into new_id; end if;
 update private.ai_provider_credentials set source=case when p_secret is null then 'removed' else 'vault' end,secret_id=new_id where provider=p_provider;
 if old_id is not null then delete from vault.secrets where id=old_id; end if;
 select document||jsonb_build_object('version',v+1,'enabled',false,'connection',jsonb_build_object('status','untested','testedAt',null,'configVersion',v+1,'errorCode',null,'structuredOutput',false,'tools',false,'embeddings',false,'temperature',false)) into d from public.ai_configurations where version=v;
 insert into public.ai_configurations(version,document,created_by) values(v+1,d,p_actor);
 update private.ai_config_state set version=v+1 where id;
 insert into public.academy_audit_events(actor_id,operation) values(p_actor,case when p_secret is null then 'remove_ai_credential' else 'replace_ai_credential' end);
 return p_secret is not null;
end $$;
revoke all on function public.ai_change_provider_secret(uuid,text,text) from public,anon,authenticated;
grant execute on function public.ai_change_provider_secret(uuid,text,text) to service_role;

create function public.ai_read_provider_secret(p_provider text,p_version bigint) returns text
language plpgsql stable security invoker set search_path='' as $$ declare v bigint; credential private.ai_provider_credentials; value text; begin
 select version into v from private.ai_config_state where id;
 if v<>p_version then raise exception 'CONFLICT'; end if;
 select * into credential from private.ai_provider_credentials where provider=p_provider;
 if credential.source<>'vault' or credential.secret_id is null then return null; end if;
 if to_regclass('vault.decrypted_secrets') is null then raise exception 'PROVIDER_UNAVAILABLE'; end if;
 select decrypted_secret into value from vault.decrypted_secrets where id=credential.secret_id;
 return value;
end $$;
revoke all on function public.ai_read_provider_secret(text,bigint) from public,anon,authenticated;
grant execute on function public.ai_read_provider_secret(text,bigint) to service_role;

create function public.ai_record_connection(p_actor uuid,p_version bigint,p_connection jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$ declare v bigint; d jsonb; begin
 perform private.ai_assert_admin(p_actor);
 select version into v from private.ai_config_state where id for update;
 if v<>p_version then raise exception 'CONFLICT'; end if;
 if p_connection->>'status' not in ('ok','error') or (p_connection->>'configVersion')::bigint<>v then raise exception 'INVALID_INPUT'; end if;
 update public.ai_configurations set document=document||jsonb_build_object('connection',p_connection) where version=v returning document into d;
 insert into public.academy_audit_events(actor_id,operation) values(p_actor,'test_ai_connection');
 return d;
end $$;
revoke all on function public.ai_record_connection(uuid,bigint,jsonb) from public,anon,authenticated;
grant execute on function public.ai_record_connection(uuid,bigint,jsonb) to service_role;

-- Vault remains strictly backend-only, including when default grants differ.
do $$ begin
 if to_regclass('vault.decrypted_secrets') is not null then
 revoke all on vault.decrypted_secrets,vault.secrets from public,anon,authenticated;
 grant select on vault.decrypted_secrets to service_role;
 grant select,delete on vault.secrets to service_role;
 grant usage on schema vault to service_role;
 grant execute on function vault.create_secret(text,text,text,uuid) to service_role;
 end if;
end $$;
commit;
