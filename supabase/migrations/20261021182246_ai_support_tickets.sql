begin;
create sequence private.ai_ticket_protocol;
grant usage on sequence private.ai_ticket_protocol to service_role;
create table public.ai_support_tickets (
 id uuid primary key default gen_random_uuid(), protocol text not null unique,
 user_id uuid not null references auth.users(id), conversation_id uuid not null references public.ai_conversations(id),
 subject text not null check(length(subject) between 3 and 200), summary text not null, shared_messages jsonb not null check(jsonb_typeof(shared_messages)='array' and jsonb_array_length(shared_messages)<=20),
 status text not null default 'open' check(status in ('open','in_progress','resolved')), revision integer not null default 1,
 operation_key text not null, request_fingerprint text not null, created_at timestamptz not null default clock_timestamp(), updated_at timestamptz not null default clock_timestamp(),
 unique(user_id,operation_key)
);
create index ai_tickets_queue on public.ai_support_tickets(status,id);
create index ai_tickets_owner on public.ai_support_tickets(user_id,id);
create table public.ai_ticket_replies (
 id uuid primary key default gen_random_uuid(), ticket_id uuid not null references public.ai_support_tickets(id), author_id uuid not null references auth.users(id),
 text text not null check(length(text) between 1 and 8000), created_at timestamptz not null default clock_timestamp()
);
create index ai_ticket_replies_ticket on public.ai_ticket_replies(ticket_id,created_at,id);
alter table public.ai_support_tickets enable row level security;
alter table public.ai_ticket_replies enable row level security;
revoke all on public.ai_support_tickets,public.ai_ticket_replies from public,anon,authenticated;
grant select(id,protocol,user_id,conversation_id,subject,status,revision,created_at,updated_at) on public.ai_support_tickets to authenticated;
grant select on public.ai_ticket_replies to authenticated;
grant select,insert,update on public.ai_support_tickets to service_role;
grant select,insert on public.ai_ticket_replies to service_role;
create policy requester_or_admin_ticket on public.ai_support_tickets for select to authenticated using(user_id=(select auth.uid()) or public.has_role((select auth.uid()),'admin'));
create policy ticket_reply_reader on public.ai_ticket_replies for select to authenticated using(exists(select 1 from public.ai_support_tickets t where t.id=ticket_id));
create function private.ai_assert_shared_message(p_actor uuid,p_message jsonb) returns void language plpgsql security invoker set search_path='' as $$
declare ref jsonb; fact jsonb; d jsonb; section text; current_fact jsonb; begin
 select c.document into d from public.ai_configurations c join private.ai_config_state s on s.version=c.version where s.id;
 for ref in select value from jsonb_array_elements(p_message->'sources') loop
  if not coalesce((d->>'enabled')::boolean,false) or not coalesce((d->'permissions'->>(ref->>'operation'))::boolean,false) then raise exception 'TOOL_DISABLED'; end if;
  if ref->>'referenceId' like 'help:%' then
   if not exists(select 1 from public.ai_help_articles where id=split_part(ref->>'referenceId',':',2)::uuid and revision=split_part(ref->>'referenceId',':',3)::integer and status='published') then raise exception 'CONTENT_NOT_READY'; end if;
  elsif not private.ai_source_current(p_actor,jsonb_build_object('id',ref->>'referenceId','lessonId',split_part(ref->>'url','/',3),'contentHash',ref->>'contentHash','lessonVersion',case when ref->>'referenceId' like 'lesson:%' then split_part(ref->>'referenceId',':',3)::integer else (select version from public.academy_lessons where id=split_part(ref->>'url','/',3)::uuid) end,'materialId',case when ref->>'referenceId' like 'material:%' then split_part(ref->>'referenceId',':',2) else null end)) then raise exception 'CONTENT_NOT_READY'; end if;
 end loop;
 for fact in select value from jsonb_array_elements(p_message->'facts') loop
  section:=fact->>'section';
  if section not in ('enrollments','plans','progress','grades','nextLessons') then raise exception 'INVALID_INPUT'; end if;
  current_fact:=public.ai_support_context(p_actor,false,array[section])->section;
  if current_fact is distinct from fact->'value' or current_fact->>'state'='not_permitted' then raise exception 'CONTENT_NOT_READY'; end if;
 end loop;
end $$;
revoke all on function private.ai_assert_shared_message(uuid,jsonb) from public,anon,authenticated;
grant execute on function private.ai_assert_shared_message(uuid,jsonb) to service_role;
create function public.ai_create_support_ticket(p_actor uuid,p_request jsonb,p_messages jsonb) returns uuid language plpgsql security invoker set search_path='' as $$
declare c public.ai_conversations; t public.ai_support_tickets; fingerprint text; message jsonb; original public.ai_messages; d jsonb; begin
 perform pg_advisory_xact_lock(hashtextextended(p_actor::text||':support-ticket:'||(p_request->>'idempotencyKey'),0));
 select * into c from public.ai_conversations where id=(p_request->>'conversationId')::uuid and user_id=p_actor for update;
 if c.id is null then raise exception 'NOT_FOUND'; end if;
 if not public.academy_authorize_scope(p_actor,c.scope,'read') then raise exception 'FORBIDDEN'; end if;
 select cfg.document into d from public.ai_configurations cfg join private.ai_config_state s on s.version=cfg.version where s.id;
 if not coalesce((d->'permissions'->>'create_ticket')::boolean,false) then raise exception 'TOOL_DISABLED'; end if;
 fingerprint:=encode(sha256(convert_to((p_request-'idempotencyKey')::text,'UTF8')),'hex');
 select * into t from public.ai_support_tickets where user_id=p_actor and operation_key=p_request->>'idempotencyKey';
 if t.id is not null then
  if t.request_fingerprint<>fingerprint then raise exception 'CONFLICT'; end if;
  return t.id;
 end if;
 if jsonb_typeof(p_messages)<>'array' or jsonb_array_length(p_messages)>20 or jsonb_array_length(p_messages)<>jsonb_array_length(p_request->'selectedMessageIds') or length(p_request->>'subject') not between 3 and 200 then raise exception 'INVALID_INPUT'; end if;
 for message in select value from jsonb_array_elements(p_messages) loop
  select * into original from public.ai_messages where id=(message->>'id')::uuid and conversation_id=c.id;
  if original.id is null or not (p_request->'selectedMessageIds' ? original.id::text) or original.role<>message->>'role' then raise exception 'FORBIDDEN'; end if;
  if original.role='user' and original.content->>'text' is distinct from message->>'text' then raise exception 'CONFLICT'; end if;
  perform private.ai_assert_shared_message(p_actor,message);
 end loop;
 insert into public.ai_support_tickets(protocol,user_id,conversation_id,subject,summary,shared_messages,operation_key,request_fingerprint)
 values('VYR-'||to_char(clock_timestamp() at time zone 'America/Sao_Paulo','YYYY')||'-'||lpad(nextval('private.ai_ticket_protocol')::text,8,'0'),p_actor,c.id,p_request->>'subject',p_request->>'subject',p_messages,p_request->>'idempotencyKey',fingerprint) returning id into t.id;
 return t.id;
end $$;
create function public.ai_update_support_ticket(p_actor uuid,p_ticket uuid,p_revision integer,p_status text default null,p_reply text default null) returns uuid language plpgsql security invoker set search_path='' as $$
declare t public.ai_support_tickets; begin
 select * into t from public.ai_support_tickets where id=p_ticket for update;
 if not public.has_role(p_actor,'admin') then raise exception 'FORBIDDEN'; end if;
 if t.id is null then raise exception 'NOT_FOUND'; end if;
 if t.revision<>p_revision then raise exception 'CONFLICT'; end if;
 if (p_status is null)=(p_reply is null) or (p_status is not null and p_status not in ('open','in_progress','resolved')) or (p_reply is not null and length(btrim(p_reply)) not between 1 and 8000) then raise exception 'INVALID_INPUT'; end if;
 if p_reply is not null then
  if (select count(*) from public.ai_ticket_replies where ticket_id=t.id)>=100 then raise exception 'LIMIT_REACHED'; end if;
  insert into public.ai_ticket_replies(ticket_id,author_id,text) values(t.id,p_actor,p_reply);
 end if;
 update public.ai_support_tickets set status=coalesce(p_status,status),revision=revision+1,updated_at=clock_timestamp() where id=t.id;
 return t.id;
end $$;
revoke all on function public.ai_create_support_ticket(uuid,jsonb,jsonb),public.ai_update_support_ticket(uuid,uuid,integer,text,text) from public,anon,authenticated;
grant execute on function public.ai_create_support_ticket(uuid,jsonb,jsonb),public.ai_update_support_ticket(uuid,uuid,integer,text,text) to service_role;
commit;
