begin;
create function private.assessment_freeze_published_draft() returns trigger language plpgsql set search_path='' as $$ begin
 if old.state in ('published','archived') and (tg_op='DELETE' or new.state not in ('published','archived')
 or (to_jsonb(new)-'state'-'revision'-'doc'-'updated_at') is distinct from (to_jsonb(old)-'state'-'revision'-'doc'-'updated_at')
 or (new.doc-'state'-'revision') is distinct from (old.doc-'state'-'revision')) then raise exception 'CONFLICT'; end if;
 if tg_op='DELETE' then return old; end if; return new;
end $$;
revoke all on function private.assessment_freeze_published_draft() from public,anon,authenticated;
create trigger immutable_published_private_draft before update or delete on public.assessment_drafts for each row execute function private.assessment_freeze_published_draft();
create table public.assessment_grade_analyses (
 id uuid primary key default gen_random_uuid(), attempt_id uuid not null references public.assessment_attempts(id), job_id uuid not null unique references public.ai_jobs(id), version integer not null check(version>0),
 status text not null default 'processing' check(status in ('processing','ready','failed')), error_code text, created_by uuid not null references auth.users(id), created_at timestamptz not null default clock_timestamp(), unique(attempt_id,version)
);
create table public.assessment_grade_items (
 analysis_id uuid not null references public.assessment_grade_analyses(id), question_id text not null, awarded_points numeric not null check(awarded_points>=0 and awarded_points::text<>'NaN'), feedback text not null, source_ids jsonb not null, primary key(analysis_id,question_id)
);
create table public.assessment_grade_reviews (
 id uuid primary key default gen_random_uuid(), attempt_id uuid not null references public.assessment_attempts(id), version integer not null check(version>0), based_on_revision integer not null,
 proposal_id uuid references public.assessment_grade_analyses(id), reviewer_id uuid not null references auth.users(id), justification text not null, fingerprint text not null, doc jsonb not null,
 created_at timestamptz not null default clock_timestamp(), unique(attempt_id,version), unique(attempt_id,based_on_revision)
);
alter table public.assessment_attempts add column current_review_id uuid references public.assessment_grade_reviews(id);
create function private.assessment_teacher_attempt(p_actor uuid,p_attempt uuid) returns boolean language sql stable security definer set search_path='' as $$
 select (p_actor=auth.uid() or current_setting('role',true)='service_role') and exists(select 1 from public.assessment_attempts a join public.assessment_student_versions v on v.id=a.version_id where a.id=p_attempt and private.assessment_teacher(p_actor,v.draft_id))
$$;
revoke all on function private.assessment_teacher_attempt(uuid,uuid) from public,anon;
grant execute on function private.assessment_teacher_attempt(uuid,uuid) to authenticated,service_role;
do $$ declare t text; begin
 foreach t in array array['assessment_grade_analyses','assessment_grade_items','assessment_grade_reviews'] loop
 execute format('alter table public.%I enable row level security',t); execute format('revoke all on public.%I from public,anon,authenticated',t);
 execute format('grant select on public.%I to authenticated',t); execute format('grant all on public.%I to service_role',t);
 end loop;
end $$;
create policy assessment_analysis_teacher on public.assessment_grade_analyses for select to authenticated using(private.assessment_teacher_attempt((select auth.uid()),attempt_id));
create policy assessment_grade_item_teacher on public.assessment_grade_items for select to authenticated using(exists(select 1 from public.assessment_grade_analyses a where a.id=analysis_id and private.assessment_teacher_attempt((select auth.uid()),a.attempt_id)));
create policy assessment_review_teacher on public.assessment_grade_reviews for select to authenticated using(private.assessment_teacher_attempt((select auth.uid()),attempt_id));
create trigger immutable_assessment_grade_item before update or delete on public.assessment_grade_items for each row execute function private.assessment_freeze_version();
create trigger immutable_assessment_grade_review before update or delete on public.assessment_grade_reviews for each row execute function private.assessment_freeze_version();
create function private.assessment_freeze_ready_analysis() returns trigger language plpgsql set search_path='' as $$ begin
 if old.status='ready' and (tg_op='DELETE' or to_jsonb(new) is distinct from to_jsonb(old)) then raise exception 'CONFLICT'; end if;
 if tg_op='DELETE' then return old; end if; return new;
end $$;
revoke all on function private.assessment_freeze_ready_analysis() from public,anon,authenticated;
create trigger immutable_ready_analysis before update or delete on public.assessment_grade_analyses for each row execute function private.assessment_freeze_ready_analysis();
create function private.assessment_blank(p_text text) returns boolean language sql immutable security invoker set search_path='' as $$
 select p_text is null or length(btrim(p_text,U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'))=0
$$;
revoke all on function private.assessment_blank(text) from public,anon,authenticated;
grant execute on function private.assessment_blank(text) to service_role;
create function private.assessment_proposal_view(p_id uuid) returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('id',a.id,'attemptId',a.attempt_id,'version',a.version,'status',a.status,'items',coalesce((select jsonb_agg(jsonb_build_object('questionId',question_id,'awardedPoints',awarded_points,'feedback',feedback,'sourceIds',source_ids) order by question_id) from public.assessment_grade_items where analysis_id=a.id),'[]'::jsonb)) from public.assessment_grade_analyses a where a.id=p_id
$$;
revoke all on function private.assessment_proposal_view(uuid) from public,anon,authenticated;
grant execute on function private.assessment_proposal_view(uuid) to service_role;

create function private.assessment_result_view(a public.assessment_attempts,p_actor uuid) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare doc jsonb; rules jsonb; audience jsonb; detailed boolean; items jsonb;
begin
 if a.current_review_id is null then return null; end if;
 select r.doc into doc from public.assessment_grade_reviews r where r.id=a.current_review_id and r.attempt_id=a.id;
 if private.assessment_teacher_attempt(p_actor,a.id) then return doc; end if;
 select public_doc->'rules',public_doc->'audience' into rules,audience from public.assessment_student_versions where id=a.version_id;
 detailed:=coalesce((rules->>'reviewAnswers')::boolean,false) and (
 (audience->>'dueAt' is not null and clock_timestamp()>=(audience->>'dueAt')::timestamptz)
 or ((select count(*) from public.assessment_attempts where student_user_id=a.student_user_id and version_id=a.version_id and status='submitted')>=(rules->>'attempts')::integer and not exists(select 1 from public.assessment_attempts where student_user_id=a.student_user_id and version_id=a.version_id and status='active')));
 if not detailed then return doc||jsonb_build_object('items','[]'::jsonb); end if;
 if not (rules->>'showExplanations')::boolean then
   select coalesce(jsonb_agg((x-'explanation')||jsonb_build_object('feedback','')),'[]'::jsonb) into items from jsonb_array_elements(doc->'items') x;
   doc:=doc||jsonb_build_object('items',items);
 end if;
 return doc;
end $$;
revoke all on function private.assessment_result_view(public.assessment_attempts,uuid) from public,anon,authenticated;
grant execute on function private.assessment_result_view(public.assessment_attempts,uuid) to service_role;
create or replace function private.assessment_attempt_view(a public.assessment_attempts,p_actor uuid) returns jsonb language sql volatile security invoker set search_path='' as $$
 select jsonb_build_object('id',a.id,'versionId',a.version_id,'seq',a.seq,'responses',a.responses,'revision',a.revision,'startedAt',a.started_at,'deadlineAt',a.deadline_at,'finishedAt',a.finished_at,'status',a.status,'answered',a.answered,'unanswered',a.unanswered,'serverNow',clock_timestamp(),'releasedResult',private.assessment_result_view(a,p_actor))
$$;
create function public.assessment_released_result(p_actor uuid,p_attempt uuid) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare a public.assessment_attempts; begin
 if not private.assessment_attempt_access(p_actor,p_attempt) then raise exception 'FORBIDDEN'; end if;
 select * into a from public.assessment_attempts where id=p_attempt;
 return private.assessment_result_view(a,p_actor);
end $$;
revoke all on function public.assessment_released_result(uuid,uuid) from public,anon,authenticated;
grant execute on function public.assessment_released_result(uuid,uuid) to service_role;
create function public.assessment_objective_data(p_version uuid) returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_agg((metadata-'answerKey')||question||jsonb_build_object('answerKey',k.answer_key) order by ord)
 from public.assessment_versions v join public.assessment_drafts d on d.id=v.draft_id join public.assessment_student_versions p on p.id=v.id
 cross join lateral jsonb_array_elements(p.public_doc->'questions') with ordinality q(question,ord)
 join lateral jsonb_array_elements(d.doc->'questions') m(metadata) on metadata->>'id'=question->>'id'
 join public.assessment_answer_keys k on k.version_id=v.id and k.question_id=question->>'id'
 where v.id=p_version
$$;
revoke all on function public.assessment_objective_data(uuid) from public,anon,authenticated;
grant execute on function public.assessment_objective_data(uuid) to service_role;
create function public.assessment_grading_context(p_actor uuid,p_attempt uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare a public.assessment_attempts; v public.assessment_student_versions; sources jsonb; questions jsonb; proposals jsonb;
begin
 if not private.assessment_teacher_attempt(p_actor,p_attempt) then raise exception 'FORBIDDEN'; end if;
 a:=private.assessment_finalize(p_attempt,false);
 if not private.assessment_teacher_attempt(p_actor,p_attempt) then raise exception 'FORBIDDEN'; end if;
 if a.status<>'submitted' then raise exception 'INVALID_INPUT'; end if;
 select * into v from public.assessment_student_versions where id=a.version_id;
 select s.sources,public.assessment_objective_data(a.version_id) into sources,questions from public.assessment_versions s where s.id=a.version_id;
 select coalesce(jsonb_agg(private.assessment_proposal_view(id) order by version desc),'[]'::jsonb) into proposals from (select id,version from public.assessment_grade_analyses where attempt_id=a.id order by version desc limit 20) p;
 return jsonb_build_object('attempt',private.assessment_attempt_view(a,p_actor),'assessment',v.public_doc,'sources',sources,'questions',questions,'proposals',proposals);
end $$;
revoke all on function public.assessment_grading_context(uuid,uuid) from public,anon,authenticated;
grant execute on function public.assessment_grading_context(uuid,uuid) to service_role;

create function private.assessment_analysis_job(p_actor uuid,p_job uuid,p_attempt uuid) returns public.ai_jobs language plpgsql security invoker set search_path='' as $$
declare j public.ai_jobs; a public.assessment_attempts; v public.assessment_student_versions; config jsonb;
begin
 select * into j from public.ai_jobs where id=p_job and actor_id=p_actor and operation in ('analyze_attempt','analyze_answers');
 if not found or not private.assessment_teacher_attempt(p_actor,p_attempt) then raise exception 'FORBIDDEN'; end if;
 if j.status<>'running' or j.config_version<>(select version from private.ai_config_state where id) then raise exception 'CONFLICT'; end if;
 select document into config from public.ai_configurations where version=j.config_version;
 if not (config->>'enabled')::boolean then raise exception 'AI_DISABLED'; end if;
 if not coalesce((config->'permissions'->>j.operation)::boolean,false) then raise exception 'TOOL_DISABLED'; end if;
 select * into a from public.assessment_attempts where id=p_attempt;
 if a.status<>'submitted' then raise exception 'INVALID_INPUT'; end if;
 select * into v from public.assessment_student_versions where id=a.version_id;
 if j.scope->>'courseId' is distinct from v.course_id::text or j.scope->>'classId' is distinct from v.class_id::text or j.scope->'lessonIds' is distinct from v.public_doc->'lessonIds'
 or (select payload->>'attemptId' from private.ai_job_payloads where job_id=j.id) is distinct from p_attempt::text then raise exception 'INVALID_INPUT'; end if;
 return j;
end $$;
revoke all on function private.assessment_analysis_job(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function private.assessment_analysis_job(uuid,uuid,uuid) to service_role;
create function public.assessment_begin_analysis(p_actor uuid,p_job uuid,p_attempt uuid,p_initial jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare analysis public.assessment_grade_analyses; a public.assessment_attempts; j public.ai_jobs; n integer; item jsonb; q jsonb; questions jsonb;
begin
 j:=private.assessment_analysis_job(p_actor,p_job,p_attempt);
 select * into a from public.assessment_attempts where id=p_attempt for update;
 j:=private.assessment_analysis_job(p_actor,p_job,p_attempt);
 select * into analysis from public.assessment_grade_analyses where job_id=p_job;
 if found then return private.assessment_proposal_view(analysis.id); end if;
 select coalesce(max(version),0)+1 into n from public.assessment_grade_analyses where attempt_id=p_attempt;
 insert into public.assessment_grade_analyses(attempt_id,job_id,version,created_by) values(p_attempt,p_job,n,p_actor) returning * into analysis;
 select public_doc->'questions' into questions from public.assessment_student_versions where id=a.version_id;
 for item in select value from jsonb_array_elements(p_initial) loop
   select value into q from jsonb_array_elements(questions) where value->>'id'=item->>'questionId';
   if not found or (q->>'kind'='essay' and not private.assessment_blank(a.responses->>(q->>'id'))) or (item->>'awardedPoints')::numeric<0 or (item->>'awardedPoints')::numeric>(q->>'points')::numeric then raise exception 'INVALID_INPUT'; end if;
   insert into public.assessment_grade_items(analysis_id,question_id,awarded_points,feedback,source_ids) values(analysis.id,item->>'questionId',(item->>'awardedPoints')::numeric,'','[]');
 end loop;
 return private.assessment_proposal_view(analysis.id);
end $$;
revoke all on function public.assessment_begin_analysis(uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.assessment_begin_analysis(uuid,uuid,uuid,jsonb) to service_role;
create function public.assessment_save_analysis_item(p_actor uuid,p_job uuid,p_analysis uuid,p_item jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare a public.assessment_grade_analyses; j public.ai_jobs; q jsonb;
begin
 select * into a from public.assessment_grade_analyses where id=p_analysis and job_id=p_job for update;
 if not found then raise exception 'FORBIDDEN'; end if;
 j:=private.assessment_analysis_job(p_actor,p_job,a.attempt_id);
 if a.status='ready' then raise exception 'CONFLICT'; end if;
 select value into q from jsonb_array_elements(public.assessment_objective_data((select version_id from public.assessment_attempts where id=a.attempt_id))) where value->>'id'=p_item->>'questionId';
 if not found or q->>'kind'<>'essay' or (p_item->>'awardedPoints')::numeric<0 or (p_item->>'awardedPoints')::numeric>(q->>'points')::numeric or jsonb_array_length(p_item->'sourceIds')=0 or exists(select 1 from jsonb_array_elements_text(p_item->'sourceIds') s where not q->'sourceIds' ? s) then raise exception 'INVALID_OUTPUT'; end if;
 insert into public.assessment_grade_items(analysis_id,question_id,awarded_points,feedback,source_ids) values(a.id,p_item->>'questionId',(p_item->>'awardedPoints')::numeric,p_item->>'feedback',p_item->'sourceIds') on conflict do nothing;
 return jsonb_build_object('ok',true);
end $$;
revoke all on function public.assessment_save_analysis_item(uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.assessment_save_analysis_item(uuid,uuid,uuid,jsonb) to service_role;
create function public.assessment_complete_analysis(p_actor uuid,p_job uuid,p_analysis uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare a public.assessment_grade_analyses; j public.ai_jobs; questions jsonb;
begin
 select * into a from public.assessment_grade_analyses where id=p_analysis and job_id=p_job for update;
 if not found then raise exception 'FORBIDDEN'; end if;
 j:=private.assessment_analysis_job(p_actor,p_job,a.attempt_id);
 select public_doc->'questions' into questions from public.assessment_student_versions where id=(select version_id from public.assessment_attempts where id=a.attempt_id);
 if (select count(*) from public.assessment_grade_items where analysis_id=a.id)<>jsonb_array_length(questions) then raise exception 'CONTENT_NOT_READY'; end if;
 if a.status<>'ready' then update public.assessment_grade_analyses set status='ready',error_code=null where id=a.id; end if;
 return private.assessment_proposal_view(a.id);
end $$;
revoke all on function public.assessment_complete_analysis(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.assessment_complete_analysis(uuid,uuid,uuid) to service_role;
create function public.assessment_fail_analysis(p_actor uuid,p_analysis uuid,p_error text) returns void language plpgsql security invoker set search_path='' as $$ begin
 if not exists(select 1 from public.assessment_grade_analyses where id=p_analysis and private.assessment_teacher_attempt(p_actor,attempt_id)) then raise exception 'FORBIDDEN'; end if;
 update public.assessment_grade_analyses set status='failed',error_code=p_error where id=p_analysis and status<>'ready';
end $$;
revoke all on function public.assessment_fail_analysis(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.assessment_fail_analysis(uuid,uuid,text) to service_role;

create function public.assessment_release_grade(p_actor uuid,p_attempt uuid,p_expected integer,p_proposal uuid,p_awarded jsonb,p_objective jsonb,p_feedback text,p_justification text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare a public.assessment_attempts; proposal public.assessment_grade_analyses; existing public.assessment_grade_reviews; v public.assessment_student_versions; q jsonb; key jsonb; award numeric; baseline numeric; earned numeric:=0; total numeric:=0; maximum numeric; n_correct integer:=0; n_incorrect integer:=0; n_blank integer:=0; blank boolean; items jsonb:='[]'; item_feedback text; fingerprint text; review_id uuid:=gen_random_uuid(); review_version integer; doc jsonb; released timestamptz:=clock_timestamp();
begin
 if not private.assessment_teacher_attempt(p_actor,p_attempt) then raise exception 'FORBIDDEN'; end if;
 select * into a from public.assessment_attempts where id=p_attempt for update;
 if not private.assessment_teacher_attempt(p_actor,p_attempt) then raise exception 'FORBIDDEN'; end if;
 if a.status<>'submitted' then raise exception 'INVALID_INPUT'; end if;
 fingerprint:=encode(sha256(convert_to(jsonb_build_object('actor',p_actor,'proposal',p_proposal,'awarded',p_awarded,'feedback',p_feedback,'justification',p_justification)::text,'UTF8')),'hex');
 select * into existing from public.assessment_grade_reviews where attempt_id=a.id and based_on_revision=p_expected;
 if found then
   if existing.fingerprint=fingerprint and a.current_review_id=existing.id then return existing.doc; end if;
   raise exception 'CONFLICT';
 end if;
 if a.revision<>p_expected then raise exception 'CONFLICT'; end if;
 if p_proposal is not null then
   select * into proposal from public.assessment_grade_analyses where id=p_proposal and attempt_id=a.id and status='ready';
   if not found then raise exception 'INVALID_INPUT'; end if;
 end if;
 select * into v from public.assessment_student_versions where id=a.version_id;
 if jsonb_typeof(p_awarded)<>'object' or (select count(*) from jsonb_each(p_awarded))<>jsonb_array_length(v.public_doc->'questions') then raise exception 'INVALID_INPUT'; end if;
 for q in select value from jsonb_array_elements(public.assessment_objective_data(v.id)) loop
   if jsonb_typeof(p_awarded->(q->>'id')) is distinct from 'number' then raise exception 'INVALID_INPUT'; end if;
   award:=(p_awarded->>(q->>'id'))::numeric;
   if award::text='NaN' or award<0 or award>(q->>'points')::numeric then raise exception 'INVALID_INPUT'; end if;
   blank:=private.assessment_blank(a.responses->>(q->>'id'));
   if blank and award<>0 then raise exception 'INVALID_INPUT'; end if;
   baseline:=null; item_feedback:='';
   if p_proposal is not null then select awarded_points,feedback into baseline,item_feedback from public.assessment_grade_items where analysis_id=p_proposal and question_id=q->>'id';
   elsif p_objective ? (q->>'id') then baseline:=(p_objective->>(q->>'id'))::numeric;
   elsif q->>'kind'<>'essay' or blank then raise exception 'INVALID_INPUT'; end if;
   if baseline is not null and award<>baseline and length(btrim(coalesce(p_justification,'')))=0 then raise exception 'INVALID_INPUT'; end if;
   earned:=earned+award; total:=total+(q->>'points')::numeric;
   if blank then n_blank:=n_blank+1; elsif award=(q->>'points')::numeric then n_correct:=n_correct+1; else n_incorrect:=n_incorrect+1; end if;
   key:=q->'answerKey';
   items:=items||jsonb_build_array(jsonb_build_object('questionId',q->'id','topic',q->'topic','awardedPoints',award,'maxPoints',q->'points','correct',case when blank then null else award=(q->>'points')::numeric end,'feedback',coalesce(item_feedback,''),'correctAnswer',coalesce(key->>'correctAnswer',(select string_agg(value,' / ') from jsonb_array_elements_text(key->'acceptedAnswers'))),'explanation',coalesce(key->>'explanation','')));
 end loop;
 maximum:=(v.public_doc->'rules'->>'maxScore')::numeric;
 select coalesce(max(version),0)+1 into review_version from public.assessment_grade_reviews where attempt_id=a.id;
 doc:=jsonb_build_object('id',review_id,'attemptId',a.id,'revision',review_version,'score',earned/total*maximum,'maxScore',maximum,'normalizedScore',earned/total*10,'earned',earned,'totalPoints',total,'correct',n_correct,'incorrect',n_incorrect,'unanswered',n_blank,'feedback',p_feedback,'items',items,'reviewerId',p_actor,'analysisVersion',coalesce(proposal.version,0),'releasedAt',released);
 insert into public.assessment_grade_reviews(id,attempt_id,version,based_on_revision,proposal_id,reviewer_id,justification,fingerprint,doc) values(review_id,a.id,review_version,p_expected,p_proposal,p_actor,p_justification,fingerprint,doc);
 update public.assessment_attempts set current_review_id=review_id,revision=revision+1 where id=a.id;
 return doc;
exception when invalid_text_representation or numeric_value_out_of_range then raise exception 'INVALID_INPUT';
end $$;
revoke all on function public.assessment_release_grade(uuid,uuid,integer,uuid,jsonb,jsonb,text,text) from public,anon,authenticated;
grant execute on function public.assessment_release_grade(uuid,uuid,integer,uuid,jsonb,jsonb,text,text) to service_role;
create or replace function private.assessment_finalize(p_id uuid,p_force boolean) returns public.assessment_attempts language plpgsql security invoker set search_path='' as $$
declare a public.assessment_attempts; questions jsonb; responded integer;
begin
 select * into a from public.assessment_attempts where id=p_id for update;
 if a.id is null then raise exception 'NOT_FOUND'; end if;
 if a.status='submitted' or (not p_force and a.deadline_at>clock_timestamp()) then return a; end if;
 select public_doc->'questions' into questions from public.assessment_student_versions where id=a.version_id;
 select count(*) into responded from jsonb_array_elements(questions) q where not private.assessment_blank(a.responses->>(q->>'id'));
 update public.assessment_attempts set status='submitted',finished_at=least(clock_timestamp(),deadline_at),revision=revision+1,answered=responded,unanswered=jsonb_array_length(questions)-responded where id=p_id returning * into a;
 return a;
end $$;
create or replace function public.assessment_save_answers(p_actor uuid,p_id uuid,p_expected integer,p_edits jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare a public.assessment_attempts; questions jsonb; edit record; q jsonb; responded integer;
begin
 if not private.assessment_attempt_access(p_actor,p_id) then raise exception 'FORBIDDEN'; end if;
 select * into a from public.assessment_attempts where id=p_id for update;
 if a.student_user_id<>p_actor or not private.assessment_attempt_access(p_actor,p_id) then raise exception 'FORBIDDEN'; end if;
 a:=private.assessment_finalize(a.id,false);
 if a.deadline_at<=clock_timestamp() then return jsonb_build_object('attempt',private.assessment_attempt_view(a,p_actor),'expired',true); end if;
 if a.status<>'active' or a.revision<>p_expected then raise exception 'CONFLICT'; end if;
 if jsonb_typeof(p_edits)<>'object' or (select count(*) from jsonb_each(p_edits)) not between 1 and 60 then raise exception 'INVALID_INPUT'; end if;
 select public_doc->'questions' into questions from public.assessment_student_versions where id=a.version_id;
 for edit in select * from jsonb_each(p_edits) loop
   select value into q from jsonb_array_elements(questions) where value->>'id'=edit.key;
   if not found or jsonb_typeof(edit.value)<>'string' or length(edit.value#>>'{}')>20000 then raise exception 'INVALID_INPUT'; end if;
   if q->>'kind' in ('multiple_choice','true_false') and edit.value#>>'{}'<>'' and not q->'options' ? (edit.value#>>'{}') then raise exception 'INVALID_INPUT'; end if;
 end loop;
 a.responses:=a.responses||p_edits;
 select count(*) into responded from jsonb_array_elements(questions) x where not private.assessment_blank(a.responses->>(x->>'id'));
 update public.assessment_attempts set responses=a.responses,revision=revision+1,answered=responded,unanswered=jsonb_array_length(questions)-responded where id=p_id returning * into a;
 return jsonb_build_object('attempt',private.assessment_attempt_view(a,p_actor),'expired',false);
end $$;
commit;
