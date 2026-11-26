begin;
create table public.ai_conversations (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id), scope jsonb not null,
 next_sequence integer not null default 1, created_at timestamptz not null default clock_timestamp()
);
create index ai_conversations_owner on public.ai_conversations(user_id,created_at desc,id);
create table public.ai_messages (
 id uuid primary key default gen_random_uuid(), conversation_id uuid not null references public.ai_conversations(id), sequence integer not null,
 role text not null check(role in ('user','assistant')), content jsonb not null, operation_key text, reply_to_message_id uuid,
 created_at timestamptz not null default clock_timestamp(), unique(conversation_id,sequence), unique(conversation_id,operation_key), unique(id,conversation_id),
 foreign key(reply_to_message_id,conversation_id) references public.ai_messages(id,conversation_id),
 check ((role='user' and reply_to_message_id is null and operation_key is not null) or (role='assistant' and reply_to_message_id is not null and operation_key is null))
);
create unique index ai_message_one_reply on public.ai_messages(reply_to_message_id) where role='assistant';
alter table public.ai_conversations enable row level security;
alter table public.ai_messages enable row level security;
revoke all on public.ai_conversations,public.ai_messages from public,anon,authenticated;
grant select(id,user_id,scope,created_at) on public.ai_conversations to authenticated;
grant select(id,conversation_id,sequence,role,reply_to_message_id,created_at) on public.ai_messages to authenticated;
grant select,insert,update on public.ai_conversations to service_role;
grant select,insert on public.ai_messages to service_role;
create policy own_conversation on public.ai_conversations for select to authenticated using (user_id=(select auth.uid()) and public.academy_authorize_scope((select auth.uid()),scope,'read'));
create policy own_message on public.ai_messages for select to authenticated using (exists(select 1 from public.ai_conversations c where c.id=conversation_id and c.user_id=(select auth.uid())));
create function public.ai_append_support_message(p_actor uuid,p_conversation uuid,p_text text,p_key text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare c public.ai_conversations; m public.ai_messages; begin
 select * into c from public.ai_conversations where id=p_conversation and user_id=p_actor for update;
 if c.id is null then raise exception 'NOT_FOUND'; end if;
 if not public.academy_authorize_scope(p_actor,c.scope,'read') then raise exception 'FORBIDDEN'; end if;
 if length(btrim(p_text)) not between 1 and 4000 or length(p_key) not between 8 and 120 then raise exception 'INVALID_INPUT'; end if;
 select * into m from public.ai_messages where conversation_id=c.id and operation_key=p_key;
 if m.id is not null then
  if m.content->>'text' is distinct from p_text then raise exception 'CONFLICT'; end if;
  return to_jsonb(m);
 end if;
 if c.next_sequence>10000 then raise exception 'LIMIT_REACHED'; end if;
 insert into public.ai_messages(conversation_id,sequence,role,content,operation_key) values(c.id,c.next_sequence,'user',jsonb_build_object('text',p_text),p_key) returning * into m;
 update public.ai_conversations set next_sequence=next_sequence+1 where id=c.id;
 return to_jsonb(m);
end $$;
create function public.ai_persist_support_answer(p_actor uuid,p_conversation uuid,p_target uuid,p_job uuid,p_token uuid,p_answer jsonb) returns uuid language plpgsql security invoker set search_path='' as $$
declare c public.ai_conversations; j public.ai_jobs; existing uuid; ref jsonb; fact jsonb; d jsonb; section text; current_facts jsonb; begin
 select * into c from public.ai_conversations where id=p_conversation and user_id=p_actor for update;
 if c.id is null or not public.academy_authorize_scope(p_actor,c.scope,'read') then raise exception 'FORBIDDEN'; end if;
 select id into existing from public.ai_messages where conversation_id=c.id and reply_to_message_id=p_target and role='assistant';
 if existing is not null then return existing; end if;
 select * into j from public.ai_jobs where id=p_job;
 if j.actor_id is distinct from p_actor or j.operation<>'support_chat' or j.status<>'running' or j.execution_token is distinct from p_token or j.lease_expires_at<=clock_timestamp() or j.config_version<>(select version from private.ai_config_state where id)
 or not exists(select 1 from private.ai_job_payloads where job_id=j.id and payload->>'conversationId'=c.id::text and payload->>'messageId'=p_target::text)
 or not exists(select 1 from public.ai_messages where id=p_target and conversation_id=c.id and role='user') then raise exception 'CONFLICT'; end if;
 select document into d from public.ai_configurations where version=j.config_version;
 if not coalesce((d->>'enabled')::boolean,false) or not coalesce((d->'permissions'->>'support_chat')::boolean,false) then raise exception 'TOOL_DISABLED'; end if;
 if jsonb_typeof(p_answer->'sources')<>'array' or jsonb_array_length(p_answer->'sources')>5 or jsonb_typeof(p_answer->'facts')<>'array' or jsonb_array_length(p_answer->'facts')>5 then raise exception 'INVALID_INPUT'; end if;
 for ref in select value from jsonb_array_elements(p_answer->'sources') loop
  if not coalesce((d->'permissions'->>(ref->>'operation'))::boolean,false) then raise exception 'TOOL_DISABLED'; end if;
  if ref->>'referenceId' like 'help:%' then
   if not exists(select 1 from public.ai_help_articles where id=split_part(ref->>'referenceId',':',2)::uuid and revision=split_part(ref->>'referenceId',':',3)::integer and status='published') then raise exception 'CONTENT_NOT_READY'; end if;
  elsif not private.ai_source_current(p_actor,jsonb_build_object('id',ref->>'referenceId','lessonId',split_part(ref->>'url','/',3),'contentHash',ref->>'contentHash','lessonVersion',case when ref->>'referenceId' like 'lesson:%' then split_part(ref->>'referenceId',':',3)::integer else (select l.version from public.academy_lessons l where l.id=split_part(ref->>'url','/',3)::uuid) end,'materialId',case when ref->>'referenceId' like 'material:%' then split_part(ref->>'referenceId',':',2) else null end)) then raise exception 'CONTENT_NOT_READY'; end if;
 end loop;
 for fact in select value from jsonb_array_elements(p_answer->'facts') loop
  section:=fact->>'section';
  if section not in ('enrollments','plans','progress','grades','nextLessons') then raise exception 'INVALID_INPUT'; end if;
  current_facts:=public.ai_support_context(p_actor,false,array[section])->section;
  if current_facts is distinct from fact->'value' or current_facts->>'state'='not_permitted' then raise exception 'CONTENT_NOT_READY'; end if;
 end loop;
 insert into public.ai_messages(conversation_id,sequence,role,content,reply_to_message_id) values(c.id,c.next_sequence,'assistant',p_answer,p_target) returning id into existing;
 update public.ai_conversations set next_sequence=next_sequence+1 where id=c.id;
 return existing;
end $$;
revoke all on function public.ai_append_support_message(uuid,uuid,text,text),public.ai_persist_support_answer(uuid,uuid,uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.ai_append_support_message(uuid,uuid,text,text),public.ai_persist_support_answer(uuid,uuid,uuid,uuid,uuid,jsonb) to service_role;
commit;
