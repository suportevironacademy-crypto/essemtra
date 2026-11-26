begin;
create table public.ai_jobs (
 id uuid primary key default gen_random_uuid(), actor_id uuid not null references auth.users(id), operation text not null,
 scope jsonb not null, config_version bigint not null references public.ai_configurations(version), idempotency_key text not null check(length(idempotency_key) between 8 and 120), request_fingerprint text not null,
 status text not null default 'queued' check(status in ('queued','running','retrying','succeeded','failed','cancelled')),
 progress integer not null default 0 check(progress between 0 and 100), attempt_count integer not null default 0 check(attempt_count between 0 and 3),
 result_ref text, run_id text, error_code text, execution_token uuid, lease_expires_at timestamptz,
 dispatch_token uuid, dispatch_expires_at timestamptz, created_at timestamptz not null default clock_timestamp(), finished_at timestamptz,
 unique(actor_id,operation,idempotency_key)
);
create index ai_jobs_recovery on public.ai_jobs(status,lease_expires_at,dispatch_expires_at);
alter table public.ai_jobs enable row level security;
revoke all on public.ai_jobs from public,anon,authenticated;
grant select on public.ai_jobs to authenticated;
grant select,insert,update on public.ai_jobs to service_role;
create table private.ai_job_payloads (job_id uuid primary key references public.ai_jobs(id), payload jsonb not null);
alter table private.ai_job_payloads enable row level security;
revoke all on private.ai_job_payloads from public,anon,authenticated;
grant select,insert on private.ai_job_payloads to service_role;

create function private.ai_job_access(p_actor uuid,p_operation text,p_scope jsonb) returns boolean language sql stable security invoker set search_path='' as $$
 select public.academy_authorize_scope(p_actor,p_scope,case when p_operation='test_connection' then 'admin' when p_operation in ('generate_exercise','generate_exam','analyze_attempt','analyze_answers','create_review','extract_material','index_content') then 'teach' else 'read' end)
$$;
revoke all on function private.ai_job_access(uuid,text,jsonb) from public,anon;
grant execute on function private.ai_job_access(uuid,text,jsonb) to authenticated,service_role;
create policy own_scoped_job on public.ai_jobs for select to authenticated using ((actor_id=auth.uid() or public.has_role(auth.uid(),'admin')) and private.ai_job_access(auth.uid(),operation,scope));
create function private.ai_job_view(j public.ai_jobs) returns jsonb language sql immutable security invoker set search_path='' as $$
 select jsonb_build_object('id',j.id,'actorId',j.actor_id,'operation',j.operation,'scope',j.scope,'status',j.status,'configVersion',j.config_version,'progress',j.progress,'attemptCount',j.attempt_count,'resultRef',j.result_ref,'runId',j.run_id,'errorCode',j.error_code,'createdAt',j.created_at,'finishedAt',j.finished_at)
$$;
revoke all on function private.ai_job_view(public.ai_jobs) from public,anon,authenticated;
grant execute on function private.ai_job_view(public.ai_jobs) to service_role;

create function public.ai_enqueue_job(p_actor uuid,p_request jsonb,p_config bigint) returns jsonb language plpgsql security invoker set search_path='' as $$
declare j public.ai_jobs; fingerprint text; begin
 if not private.ai_job_access(p_actor,p_request->>'operation',p_request->'scope') then raise exception 'FORBIDDEN'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_actor::text||':'||(p_request->>'operation')||':'||(p_request->>'idempotencyKey'),0));
 fingerprint:=encode(sha256(convert_to((p_request-'idempotencyKey')::text,'UTF8')),'hex');
 select * into j from public.ai_jobs where actor_id=p_actor and operation=p_request->>'operation' and idempotency_key=p_request->>'idempotencyKey';
 if found then
   if j.request_fingerprint<>fingerprint then raise exception 'CONFLICT'; end if;
   return private.ai_job_view(j);
 end if;
 if p_config<>(select version from private.ai_config_state where id) then raise exception 'CONFLICT'; end if;
 insert into public.ai_jobs(actor_id,operation,scope,config_version,idempotency_key,request_fingerprint) values(p_actor,p_request->>'operation',p_request->'scope',p_config,p_request->>'idempotencyKey',fingerprint) returning * into j;
 insert into private.ai_job_payloads(job_id,payload) values(j.id,p_request->'payload');
 insert into public.ai_audit_events(actor_id,request_id,operation,event) values(p_actor,j.id::text,j.operation,'job_queued');
 return private.ai_job_view(j);
end $$;
create function public.ai_claim_dispatch(p_id uuid) returns uuid language plpgsql security invoker set search_path='' as $$
declare token uuid; begin
 update public.ai_jobs set dispatch_token=gen_random_uuid(),dispatch_expires_at=clock_timestamp()+interval '30 seconds'
 where id=p_id and status in ('queued','retrying','running') and (dispatch_expires_at is null or dispatch_expires_at<=clock_timestamp()) and (run_id is null or (status='running' and lease_expires_at<=clock_timestamp())) returning dispatch_token into token;
 return token;
end $$;
create function public.ai_record_dispatch(p_id uuid,p_token uuid,p_run text) returns boolean language plpgsql security invoker set search_path='' as $$
begin
 update public.ai_jobs set run_id=coalesce(p_run,run_id),dispatch_token=null,dispatch_expires_at=null,error_code=case when status='queued' then case when p_run is null then 'WORKER_UNAVAILABLE' else null end else error_code end where id=p_id and dispatch_token=p_token;
 return found;
end $$;
create function public.ai_claim_job(p_id uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare j public.ai_jobs; token uuid; begin
 select * into j from public.ai_jobs where id=p_id for update;
 if not found then raise exception 'NOT_FOUND'; end if;
 if j.status in ('succeeded','cancelled','failed') then return jsonb_build_object('terminal',true,'job',private.ai_job_view(j)); end if;
 if j.status='running' and j.lease_expires_at>clock_timestamp() then return null; end if;
 if j.attempt_count>=3 then
   update public.ai_jobs set status='failed',error_code='WORKER_UNAVAILABLE',finished_at=clock_timestamp() where id=p_id returning * into j;
   return jsonb_build_object('terminal',true,'job',private.ai_job_view(j));
 end if;
 if not private.ai_job_access(j.actor_id,j.operation,j.scope) then raise exception 'FORBIDDEN'; end if;
 if j.config_version<>(select version from private.ai_config_state where id) then raise exception 'CONFLICT'; end if;
 token:=gen_random_uuid();
 update public.ai_jobs set status='running',attempt_count=attempt_count+1,execution_token=token,lease_expires_at=clock_timestamp()+interval '10 minutes',progress=10,error_code=null where id=p_id returning * into j;
 return jsonb_build_object('terminal',false,'job',private.ai_job_view(j),'token',token,'payload',(select payload from private.ai_job_payloads where job_id=p_id));
end $$;
create function public.ai_finish_job(p_id uuid,p_token uuid,p_result text,p_error text,p_retry boolean) returns jsonb language plpgsql security invoker set search_path='' as $$
declare j public.ai_jobs; begin
 select * into j from public.ai_jobs where id=p_id for update;
 if not found then raise exception 'NOT_FOUND'; end if;
 if j.execution_token is distinct from p_token or j.status<>'running' or j.lease_expires_at<=clock_timestamp() then raise exception 'CONFLICT'; end if;
 if p_error is null then
   if not private.ai_job_access(j.actor_id,j.operation,j.scope) then raise exception 'FORBIDDEN'; end if;
   if j.config_version<>(select version from private.ai_config_state where id) then raise exception 'CONFLICT'; end if;
 end if;
 update public.ai_jobs set status=case when p_error is null then 'succeeded' when p_retry and j.attempt_count<3 then 'retrying' when p_error in ('FORBIDDEN','UNAUTHORIZED','AI_DISABLED','TOOL_DISABLED','CONFLICT') then 'cancelled' else 'failed' end,
 result_ref=case when p_error is null then p_result else null end,error_code=p_error,progress=case when p_error is null then 100 else progress end,
 lease_expires_at=null,execution_token=null,finished_at=case when p_error is null or not p_retry or j.attempt_count>=3 then clock_timestamp() else null end where id=p_id returning * into j;
 insert into public.ai_audit_events(actor_id,request_id,operation,event,error_code) values(j.actor_id,j.id::text,j.operation,'job_'||j.status,p_error);
 return private.ai_job_view(j);
end $$;
create function public.ai_retry_job(p_actor uuid,p_id uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare j public.ai_jobs; begin
 select * into j from public.ai_jobs where id=p_id for update;
 if not found then raise exception 'NOT_FOUND'; end if;
 if j.actor_id<>p_actor and not exists(select 1 from public.user_roles where user_id=p_actor and role='admin') then raise exception 'FORBIDDEN'; end if;
 if not private.ai_job_access(j.actor_id,j.operation,j.scope) then raise exception 'FORBIDDEN'; end if;
 if j.config_version<>(select version from private.ai_config_state where id) then raise exception 'CONFLICT'; end if;
 if j.attempt_count>=3 then raise exception 'CONFLICT'; end if;
 if j.status='failed' and j.error_code in ('PROVIDER_UNAVAILABLE','WORKER_UNAVAILABLE') then
   update public.ai_jobs set status='queued',run_id=null,error_code=null,finished_at=null,dispatch_token=null,dispatch_expires_at=null where id=p_id returning * into j;
 end if;
 return private.ai_job_view(j);
end $$;
create function public.ai_reject_job(p_id uuid,p_error text) returns boolean language plpgsql security invoker set search_path='' as $$
begin
 if p_error not in ('UNAUTHORIZED','FORBIDDEN','AI_DISABLED','TOOL_DISABLED','CONFLICT','WORKER_UNAVAILABLE','PROVIDER_UNAVAILABLE','INVALID_INPUT') then raise exception 'INVALID_INPUT'; end if;
 update public.ai_jobs set status=case when p_error in ('WORKER_UNAVAILABLE','PROVIDER_UNAVAILABLE') then 'failed' else 'cancelled' end,error_code=p_error,finished_at=clock_timestamp(),result_ref=null
 where id=p_id and (status in ('queued','retrying') or (status='running' and lease_expires_at<=clock_timestamp()));
 return found;
end $$;
create function public.ai_recover_dispatch(p_id uuid,p_run text) returns boolean language plpgsql security invoker set search_path='' as $$
begin
 update public.ai_jobs set run_id=null,dispatch_token=null,dispatch_expires_at=null
 where id=p_id and run_id=p_run and (status in ('queued','retrying') or (status='running' and lease_expires_at<=clock_timestamp()));
 return found;
end $$;
do $$ declare signature text; begin
 foreach signature in array array['ai_enqueue_job(uuid,jsonb,bigint)','ai_claim_dispatch(uuid)','ai_record_dispatch(uuid,uuid,text)','ai_claim_job(uuid)','ai_finish_job(uuid,uuid,text,text,boolean)','ai_retry_job(uuid,uuid)','ai_reject_job(uuid,text)','ai_recover_dispatch(uuid,text)'] loop
 execute 'revoke all on function public.'||signature||' from public,anon,authenticated';
 execute 'grant execute on function public.'||signature||' to service_role';
 end loop;
end $$;
commit;
