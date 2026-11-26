begin;
alter function public.ai_append_support_message(uuid,uuid,text,text) set schema private;
create function public.ai_enqueue_support_message(p_actor uuid,p_conversation uuid,p_text text,p_key text,p_config bigint) returns jsonb language plpgsql security invoker set search_path='' as $$
declare c public.ai_conversations; m jsonb; d jsonb; current_version bigint; begin
 perform private.academy_assert_actor(p_actor);
 select version into current_version from private.ai_config_state where id for share;
 if p_config<>current_version then raise exception 'CONFLICT'; end if;
 select document into d from public.ai_configurations where version=current_version;
 if not coalesce((d->>'enabled')::boolean,false) then raise exception 'AI_DISABLED'; end if;
 if d->'connection'->>'status'<>'ok' then raise exception 'PROVIDER_UNAVAILABLE'; end if;
 if not coalesce((d->'permissions'->>'support_chat')::boolean,false) then raise exception 'TOOL_DISABLED'; end if;
 select * into c from public.ai_conversations where id=p_conversation and user_id=p_actor for update;
 if c.id is null then raise exception 'NOT_FOUND'; end if;
 m:=private.ai_append_support_message(p_actor,c.id,p_text,p_key);
 -- Message and execution intent commit together. Dispatch can be resumed by
 -- the ordinary owner recovery flow even if the HTTP response is lost.
 perform public.ai_enqueue_job(p_actor,jsonb_build_object('operation','support_chat','scope',c.scope,
  'payload',jsonb_build_object('conversationId',c.id,'messageId',m->>'id'),'idempotencyKey','support:'||(m->>'id')),current_version);
 return m;
end $$;
revoke all on function public.ai_enqueue_support_message(uuid,uuid,text,text,bigint) from public,anon,authenticated;
grant execute on function public.ai_enqueue_support_message(uuid,uuid,text,text,bigint) to service_role;
commit;
