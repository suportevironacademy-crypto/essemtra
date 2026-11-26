begin;
create table public.ai_notifications (
 id uuid primary key default gen_random_uuid(), recipient_id uuid not null references auth.users(id),
 job_id uuid references public.ai_jobs(id), event_id uuid references public.ai_domain_events(id), review_id uuid references public.assessment_grade_reviews(id),
 type text not null, scope jsonb not null, access text not null check(access in ('read','teach','admin')),
 title text not null, message text not null, url text check(url ~ '^/[^/]'),
 created_at timestamptz not null default clock_timestamp(), read_at timestamptz,
 check(num_nonnulls(job_id,event_id,review_id)=1), unique(job_id,recipient_id,type), unique(event_id,recipient_id,type), unique(review_id,recipient_id,type)
);
create index ai_notifications_recipient on public.ai_notifications(recipient_id,created_at desc,id desc);
create index ai_notifications_unread on public.ai_notifications(recipient_id) where read_at is null;
alter table public.ai_notifications enable row level security;
revoke all on public.ai_notifications from public,anon,authenticated;
grant select on public.ai_notifications to authenticated;
grant select,insert,update on public.ai_notifications to service_role;
create policy own_current_notification on public.ai_notifications for select to authenticated using(recipient_id=(select auth.uid()) and public.academy_authorize_scope((select auth.uid()),scope,access));

create function private.ai_notify_job() returns trigger language plpgsql security definer set search_path='' as $$
declare heading text; body text; target text; draft uuid; attempt uuid; conversation uuid; permission text; begin
 if new.status not in ('succeeded','failed','cancelled') or new.status=old.status then return new; end if;
 permission:=case when new.operation='test_connection' then 'admin' when new.operation in ('generate_exam','generate_exercise','create_review','analyze_attempt','analyze_answers','extract_material','index_content') then 'teach' else 'read' end;
 if new.status='failed' then heading:='Tarefa não concluída'; body:='Consulte o motivo e as opções de retomada na atividade.';
 elsif new.status='cancelled' then heading:='Tarefa cancelada'; body:='A configuração ou o acesso mudou. Os resultados já salvos foram preservados.';
 elsif new.operation in ('generate_exam','generate_exercise','create_review') then
  select g.draft_id into draft from private.assessment_generation_results g join public.assessment_drafts d on d.id=g.draft_id where g.job_id=new.id and g.actor_id=new.actor_id;
  if draft is null then return new; end if; heading:='Rascunho pronto para revisão'; body:='Revise as questões e confirme a publicação para os alunos.'; target:='/professor/avaliacoes?draftId='||draft;
 elsif new.operation in ('analyze_attempt','analyze_answers') then
  select a.attempt_id into attempt from public.assessment_grade_analyses a where a.job_id=new.id and a.status='ready';
  if attempt is null then return new; end if; heading:='Análise pronta para revisão'; body:='Confira a proposta e confirme a liberação da nota.'; target:='/professor/avaliacoes?tab=corrections&attemptId='||attempt;
 elsif new.operation='support_chat' then
  select (p.payload->>'conversationId')::uuid into conversation from private.ai_job_payloads p join public.ai_conversations c on c.id=(p.payload->>'conversationId')::uuid and c.user_id=new.actor_id where p.job_id=new.id;
  if conversation is null then return new; end if; heading:='Resposta do assistente disponível'; body:='Abra a conversa para consultar a resposta.'; target:='/assistente?conversationId='||conversation;
 elsif new.operation='extract_material' then heading:='Extração do material concluída'; body:='Confira o estado e as fontes do material na base de conhecimento.'; target:=case when public.has_role(new.actor_id,'admin') then '/admin/ia' else '/professor/materiais' end;
 elsif new.operation='index_content' then heading:='Índice de conteúdo atualizado'; body:='A busca pode consultar as fontes autorizadas do curso.'; target:=case when public.has_role(new.actor_id,'admin') then '/admin/ia' else '/professor/materiais' end;
 elsif new.operation='test_connection' then heading:='Teste de conexão concluído'; body:='Consulte as capacidades verificadas na configuração.'; target:='/admin/ia';
 else return new; end if;
 insert into public.ai_notifications(recipient_id,job_id,type,scope,access,title,message,url) values(new.actor_id,new.id,new.status,new.scope,permission,heading,body,target) on conflict do nothing;
 return new;
end $$;
create trigger ai_notify_terminal_job after update on public.ai_jobs for each row execute function private.ai_notify_job();
create function private.ai_notify_event() returns trigger language plpgsql security definer set search_path='' as $$ begin
 if new.status='needs_content' and new.status is distinct from old.status then
 insert into public.ai_notifications(recipient_id,event_id,type,scope,access,title,message,url) values(new.responsible_id,new.id,'needs_content',new.scope,'teach','Conteúdo oficial necessário','Cadastre o texto ou um material legível antes de solicitar a geração.',case when public.has_role(new.responsible_id,'admin') then '/admin/ia' else '/professor/materiais' end) on conflict do nothing;
 end if; return new;
end $$;
create trigger ai_notify_content_needed after update on public.ai_domain_events for each row execute function private.ai_notify_event();
create function private.ai_notify_review() returns trigger language plpgsql security definer set search_path='' as $$
declare a public.assessment_attempts; doc jsonb; begin
 select * into a from public.assessment_attempts where id=new.attempt_id;
 select public_doc into doc from public.assessment_student_versions where id=a.version_id;
 insert into public.ai_notifications(recipient_id,review_id,type,scope,access,title,message,url) values(a.student_user_id,new.id,'grade_released',jsonb_strip_nulls(jsonb_build_object('courseId',doc->>'courseId','classId',doc->>'classId','lessonIds',doc->'lessonIds')),'read','Resultado liberado pelo professor','Seu resultado foi revisado e está disponível na avaliação.','/avaliacoes/'||a.version_id||'/resultado?attemptId='||a.id) on conflict do nothing;
 return new;
end $$;
create trigger ai_notify_human_review after insert on public.assessment_grade_reviews for each row execute function private.ai_notify_review();
revoke all on function private.ai_notify_job(),private.ai_notify_event(),private.ai_notify_review() from public,anon,authenticated;

create function public.ai_list_activity(p_actor uuid,p_limit integer,p_cursor jsonb default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare entries jsonb; unread bigint; begin
 perform private.academy_assert_actor(p_actor);
 if p_limit not between 1 and 50 then raise exception 'INVALID_INPUT'; end if;
 with feed as (
  select j.id,j.created_at,'job'::text kind,jsonb_build_object('kind','job','id',j.id,'createdAt',j.created_at,'job',private.ai_job_view(j)) item from public.ai_jobs j where j.actor_id=p_actor and private.ai_job_access(p_actor,j.operation,j.scope)
  union all
  select e.id,e.created_at,'event',jsonb_build_object('kind','event','id',e.id,'createdAt',e.created_at,'event',jsonb_build_object('type',e.type,'status',e.status,'reason',e.reason,'jobId',e.job_id,'entityId',e.entity_id,'entityVersion',e.entity_version)) from public.ai_domain_events e where public.academy_authorize_scope(p_actor,e.scope,'teach')
  union all
  select n.id,n.created_at,'notification',jsonb_build_object('kind','notification','id',n.id,'createdAt',n.created_at,'notification',jsonb_build_object('id',n.id,'title',n.title,'message',n.message,'url',n.url,'readAt',n.read_at)) from public.ai_notifications n where n.recipient_id=p_actor and public.academy_authorize_scope(p_actor,n.scope,n.access)
 ), page as (select * from feed where p_cursor is null or (created_at,kind,id)<((p_cursor->>'createdAt')::timestamptz,p_cursor->>'kind',(p_cursor->>'id')::uuid) order by created_at desc,kind desc,id desc limit p_limit+1)
 select coalesce(jsonb_agg(item order by created_at desc,kind desc,id desc),'[]'::jsonb) into entries from page;
 select count(*) into unread from public.ai_notifications n where n.recipient_id=p_actor and n.read_at is null and public.academy_authorize_scope(p_actor,n.scope,n.access);
 return jsonb_build_object('items',entries,'unreadCount',unread);
end $$;
create function public.ai_mark_notification_read(p_actor uuid,p_id uuid) returns void language plpgsql security definer set search_path='' as $$ begin
 perform private.academy_assert_actor(p_actor);
 update public.ai_notifications n set read_at=coalesce(n.read_at,clock_timestamp()) where n.id=p_id and n.recipient_id=p_actor and public.academy_authorize_scope(p_actor,n.scope,n.access);
 if not found then raise exception 'NOT_FOUND'; end if;
end $$;
revoke all on function public.ai_list_activity(uuid,integer,jsonb),public.ai_mark_notification_read(uuid,uuid) from public,anon;
grant execute on function public.ai_list_activity(uuid,integer,jsonb),public.ai_mark_notification_read(uuid,uuid) to authenticated,service_role;
commit;
