begin;
create function public.ai_assert_job_execution(p_actor uuid,p_job uuid,p_token uuid,p_lock boolean default false) returns boolean language plpgsql security invoker set search_path='' as $$
declare j public.ai_jobs; d jsonb; begin
 if p_lock then select * into j from public.ai_jobs where id=p_job for update; else select * into j from public.ai_jobs where id=p_job; end if;
 if j.id is null or j.actor_id is distinct from p_actor or j.status<>'running' or j.execution_token is distinct from p_token or j.lease_expires_at<=clock_timestamp() or j.config_version<>(select version from private.ai_config_state where id) then raise exception 'CONFLICT'; end if;
 if not private.ai_job_access(p_actor,j.operation,j.scope) then raise exception 'FORBIDDEN'; end if;
 select document into d from public.ai_configurations where version=j.config_version;
 if j.operation not in ('test_connection','extract_material','create_ticket') then
  if not coalesce((d->>'enabled')::boolean,false) then raise exception 'AI_DISABLED'; end if;
  if d->'connection'->>'status'<>'ok' then raise exception 'PROVIDER_UNAVAILABLE'; end if;
 end if;
 if d->'permissions' ? j.operation and not coalesce((d->'permissions'->>j.operation)::boolean,false) then raise exception 'TOOL_DISABLED'; end if;
 perform public.ai_assert_automation_job(j.id); return true;
end $$;
revoke all on function public.ai_assert_job_execution(uuid,uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.ai_assert_job_execution(uuid,uuid,uuid,boolean) to service_role;

-- Internal old implementations are no longer exposed as unfenced public RPCs.
alter function public.assessment_save_generated(uuid,uuid,uuid,integer,jsonb) set schema private;
alter function public.assessment_begin_analysis(uuid,uuid,uuid,jsonb) set schema private;
alter function public.assessment_save_analysis_item(uuid,uuid,uuid,jsonb) set schema private;
alter function public.assessment_complete_analysis(uuid,uuid,uuid) set schema private;
alter function public.assessment_fail_analysis(uuid,uuid,text) set schema private;
create function public.assessment_save_generated(p_actor uuid,p_job uuid,p_base uuid,p_expected integer,p_doc jsonb,p_token uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare result jsonb; begin
 perform public.ai_assert_job_execution(p_actor,p_job,p_token,true);
 result:=private.assessment_save_generated(p_actor,p_job,p_base,p_expected,p_doc);
 perform public.ai_assert_job_execution(p_actor,p_job,p_token,true); return result;
end $$;
create function public.assessment_begin_analysis(p_actor uuid,p_job uuid,p_attempt uuid,p_initial jsonb,p_token uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare result jsonb; begin
 perform public.ai_assert_job_execution(p_actor,p_job,p_token,true);
 result:=private.assessment_begin_analysis(p_actor,p_job,p_attempt,p_initial);
 perform public.ai_assert_job_execution(p_actor,p_job,p_token,true); return result;
end $$;
create function public.assessment_save_analysis_item(p_actor uuid,p_job uuid,p_analysis uuid,p_item jsonb,p_token uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare result jsonb; begin
 perform public.ai_assert_job_execution(p_actor,p_job,p_token,true);
 result:=private.assessment_save_analysis_item(p_actor,p_job,p_analysis,p_item);
 perform public.ai_assert_job_execution(p_actor,p_job,p_token,true); return result;
end $$;
create function public.assessment_complete_analysis(p_actor uuid,p_job uuid,p_analysis uuid,p_token uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare result jsonb; begin
 perform public.ai_assert_job_execution(p_actor,p_job,p_token,true);
 result:=private.assessment_complete_analysis(p_actor,p_job,p_analysis);
 perform public.ai_assert_job_execution(p_actor,p_job,p_token,true); return result;
end $$;
create function public.assessment_fail_analysis(p_actor uuid,p_analysis uuid,p_error text,p_token uuid) returns void language plpgsql security invoker set search_path='' as $$
declare job uuid; begin
 select job_id into job from public.assessment_grade_analyses where id=p_analysis;
 perform public.ai_assert_job_execution(p_actor,job,p_token,true);
 perform private.assessment_fail_analysis(p_actor,p_analysis,p_error);
 perform public.ai_assert_job_execution(p_actor,job,p_token,true);
end $$;
revoke all on function public.assessment_save_generated(uuid,uuid,uuid,integer,jsonb,uuid),public.assessment_begin_analysis(uuid,uuid,uuid,jsonb,uuid),public.assessment_save_analysis_item(uuid,uuid,uuid,jsonb,uuid),public.assessment_complete_analysis(uuid,uuid,uuid,uuid),public.assessment_fail_analysis(uuid,uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.assessment_save_generated(uuid,uuid,uuid,integer,jsonb,uuid),public.assessment_begin_analysis(uuid,uuid,uuid,jsonb,uuid),public.assessment_save_analysis_item(uuid,uuid,uuid,jsonb,uuid),public.assessment_complete_analysis(uuid,uuid,uuid,uuid),public.assessment_fail_analysis(uuid,uuid,text,uuid) to service_role;

alter table public.ai_usage_reservations add column execution_job_id uuid references public.ai_jobs(id), add column execution_token uuid;
revoke select on public.ai_usage_reservations from authenticated;
grant select(id,request_id,actor_id,operation,scope,provider,model,config_version,course_id,status,estimated_input_tokens,max_output_tokens,price_id,currency,reserved_cost_micros,estimated_cost_micros,budget_charge_micros,usage_day,created_at,lease_expires_at,started_at,settled_at) on public.ai_usage_reservations to authenticated;
create index ai_usage_execution on public.ai_usage_reservations(execution_job_id,status,lease_expires_at);
create function public.ai_bind_usage_execution(p_id uuid,p_actor uuid,p_job uuid,p_token uuid) returns boolean language plpgsql security invoker set search_path='' as $$
declare r public.ai_usage_reservations; begin
 perform public.ai_assert_job_execution(p_actor,p_job,p_token,true);
 select * into r from public.ai_usage_reservations where id=p_id for update;
 if r.actor_id is distinct from p_actor or r.status<>'reserved' or (r.execution_job_id is not null and (r.execution_job_id<>p_job or r.execution_token is distinct from p_token)) then raise exception 'CONFLICT'; end if;
 update public.ai_usage_reservations set execution_job_id=p_job,execution_token=p_token where id=p_id; return true;
end $$;
alter function public.ai_start_usage(uuid,uuid) set schema private;
create function public.ai_start_usage(p_id uuid,p_actor uuid) returns boolean language plpgsql security invoker set search_path='' as $$
declare r public.ai_usage_reservations; begin
 select * into r from public.ai_usage_reservations where id=p_id and actor_id=p_actor;
 if r.execution_job_id is not null then perform public.ai_assert_job_execution(p_actor,r.execution_job_id,r.execution_token,true); end if;
 return private.ai_start_usage(p_id,p_actor);
end $$;
revoke all on function public.ai_bind_usage_execution(uuid,uuid,uuid,uuid),public.ai_start_usage(uuid,uuid) from public,anon,authenticated;
grant execute on function public.ai_bind_usage_execution(uuid,uuid,uuid,uuid),public.ai_start_usage(uuid,uuid) to service_role;
create function public.ai_recover_interrupted_usage(p_job uuid) returns integer language plpgsql security invoker set search_path='' as $$
declare j public.ai_jobs; r public.ai_usage_reservations; count integer:=0; begin
 select * into j from public.ai_jobs where id=p_job for update;
 if j.id is null or (j.status='running' and j.lease_expires_at>clock_timestamp()) then return 0; end if;
 for r in select * from public.ai_usage_reservations where execution_job_id=j.id and status in ('reserved','running') and (status='reserved' or lease_expires_at<=clock_timestamp()) for update loop
  if r.status='reserved' then perform public.ai_release_usage(r.id);
  else perform public.ai_settle_usage(r.id,jsonb_build_object('inputTokens',null,'outputTokens',null,'costMicros',null,'status','failed','errorCode','WORKER_UNAVAILABLE','durationMs',greatest(0,round(extract(epoch from (clock_timestamp()-r.started_at))*1000)))); end if;
  count:=count+1;
 end loop;
 return count;
end $$;
create function public.ai_cancel_unfinished_job(p_actor uuid,p_id uuid,p_error text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare j public.ai_jobs; r public.ai_usage_reservations; begin
 select * into j from public.ai_jobs where id=p_id for update;
 if j.id is null or (j.actor_id<>p_actor and not public.has_role(p_actor,'admin')) or not private.ai_job_access(p_actor,j.operation,j.scope) then raise exception 'FORBIDDEN'; end if;
 if j.status in ('succeeded','failed','cancelled') then return private.ai_job_view(j); end if;
 if p_error not in ('AI_DISABLED','TOOL_DISABLED','FORBIDDEN','CONFLICT','UNAUTHORIZED','CONTENT_NOT_READY') then raise exception 'INVALID_INPUT'; end if;
 update public.ai_jobs set status='cancelled',error_code=p_error,execution_token=null,lease_expires_at=null,finished_at=clock_timestamp() where id=j.id returning * into j;
 for r in select * from public.ai_usage_reservations where execution_job_id=j.id and status='reserved' for update loop perform public.ai_release_usage(r.id); end loop;
 return private.ai_job_view(j);
end $$;
create function public.ai_recover_event_dispatch(p_id uuid,p_run text) returns boolean language plpgsql security invoker set search_path='' as $$ begin
 update public.ai_domain_events set run_id=null,dispatch_token=null,dispatch_expires_at=null where id=p_id and run_id=p_run and (status='pending' or (status='dispatching' and lease_expires_at<=clock_timestamp())); return found;
end $$;
revoke all on function public.ai_recover_interrupted_usage(uuid),public.ai_cancel_unfinished_job(uuid,uuid,text),public.ai_recover_event_dispatch(uuid,text) from public,anon,authenticated;
grant execute on function public.ai_recover_interrupted_usage(uuid),public.ai_cancel_unfinished_job(uuid,uuid,text),public.ai_recover_event_dispatch(uuid,text) to service_role;
commit;
