begin;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('academy-materials','academy-materials',false,20971520,array['application/pdf','text/plain']) on conflict(id) do update set public=false,file_size_limit=20971520,allowed_mime_types=array['application/pdf','text/plain'];
alter table public.academy_materials add column removed_at timestamptz, add column extraction_error text check(extraction_error in ('no_text','password_required','invalid_file','too_many_pages','too_large','text_limit','missing_file','timed_out'));
create table private.academy_material_uploads(material_id uuid primary key references public.academy_materials(id),created_by uuid not null references auth.users(id),created_at timestamptz not null default clock_timestamp());
alter table private.academy_material_uploads enable row level security;
revoke all on private.academy_material_uploads from public,anon,authenticated;
grant all on private.academy_material_uploads to service_role;
create table public.ai_material_sources (
 id text primary key,material_id uuid not null references public.academy_materials(id),lesson_id uuid not null,lesson_version integer not null,page integer not null check(page between 1 and 200),text text not null check(length(text) between 1 and 300000),content_hash text not null,
 unique(material_id,page), foreign key(lesson_id,lesson_version) references public.academy_lesson_versions(lesson_id,version),check(content_hash=encode(sha256(convert_to(text,'UTF8')),'hex'))
);
alter table public.ai_material_sources enable row level security;
revoke all on public.ai_material_sources from public,anon,authenticated;
grant select on public.ai_material_sources to authenticated;
grant all on public.ai_material_sources to service_role;
create policy material_source_scoped on public.ai_material_sources for select to authenticated using(exists(select 1 from public.academy_materials m where m.id=material_id and m.removed_at is null and m.extraction_status='ready'));
drop policy academy_material_read on public.academy_materials;
create policy academy_material_read on public.academy_materials for select to authenticated using(removed_at is null and exists(select 1 from public.academy_lessons l where l.id=lesson_id and l.version=lesson_version));
create function private.academy_material_object_access(p_path text) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.academy_materials m join public.academy_lessons l on l.id=m.lesson_id and l.version=m.lesson_version where m.storage_path=p_path and m.removed_at is null
 and public.academy_authorize_scope((select auth.uid()),jsonb_build_object('courseId',l.course_id,'classId',l.class_id,'lessonIds',jsonb_build_array(l.id)),'read'))
$$;
revoke all on function private.academy_material_object_access(text) from public,anon;
grant execute on function private.academy_material_object_access(text) to authenticated,service_role;
create policy academy_private_material_download on storage.objects for select to authenticated using(bucket_id='academy-materials' and private.academy_material_object_access(name));
-- Uploads are one-use signed grants minted by the authenticated backend. No
-- browser INSERT/UPDATE/DELETE policy can replace a versioned object.
create function public.academy_material_upload(p_actor uuid,p_lesson uuid,p_mime text,p_size bigint) returns public.academy_materials language plpgsql security invoker set search_path='' as $$
declare l public.academy_lessons; m public.academy_materials; mid uuid:=gen_random_uuid(); begin
 select * into l from public.academy_lessons where id=p_lesson;
 if not found or not public.academy_authorize_scope(p_actor,jsonb_build_object('courseId',l.course_id,'classId',l.class_id,'lessonIds',jsonb_build_array(l.id)),'teach') then raise exception 'FORBIDDEN'; end if;
 if p_mime not in ('application/pdf','text/plain') or p_size not between 1 and 20971520 then raise exception 'INVALID_INPUT'; end if;
 insert into public.academy_materials(id,lesson_id,lesson_version,storage_path,mime_type,size_bytes) values(mid,l.id,l.version,l.id::text||'/'||mid::text||case when p_mime='application/pdf' then '/document.pdf' else '/document.txt' end,p_mime,p_size) returning * into m;
 insert into private.academy_material_uploads(material_id,created_by) values(mid,p_actor); return m;
end $$;
create function private.academy_material_immutable() returns trigger language plpgsql set search_path='' as $$ begin
 if exists(select 1 from private.academy_material_uploads where material_id=old.id) and (tg_op='DELETE' or new.lesson_id is distinct from old.lesson_id or new.lesson_version is distinct from old.lesson_version or new.storage_path is distinct from old.storage_path or new.mime_type is distinct from old.mime_type or new.size_bytes is distinct from old.size_bytes or (old.content_hash is not null and new.content_hash is distinct from old.content_hash) or (old.extraction_status='ready' and (new.extraction_status is distinct from old.extraction_status or new.extracted_text is distinct from old.extracted_text))) then raise exception 'CONFLICT'; end if;
 return case when tg_op='DELETE' then old else new end;
end $$;
create trigger preserve_uploaded_material before update or delete on public.academy_materials for each row execute function private.academy_material_immutable();
create function public.academy_material_authorized(p_actor uuid,p_id uuid,p_teach boolean default false) returns public.academy_materials language plpgsql stable security invoker set search_path='' as $$
declare m public.academy_materials; l public.academy_lessons; begin
 select * into m from public.academy_materials where id=p_id and removed_at is null;
 select * into l from public.academy_lessons where id=m.lesson_id and version=m.lesson_version;
 if m.id is null or l.id is null or not public.academy_authorize_scope(p_actor,jsonb_build_object('courseId',l.course_id,'classId',l.class_id,'lessonIds',jsonb_build_array(l.id)),case when p_teach then 'teach' else 'read' end) then raise exception 'FORBIDDEN'; end if;
 return m;
end $$;
create function public.academy_material_remove(p_actor uuid,p_id uuid) returns void language plpgsql security invoker set search_path='' as $$ begin
 perform public.academy_material_authorized(p_actor,p_id,true); update public.academy_materials set removed_at=clock_timestamp() where id=p_id;
end $$;
create function public.academy_material_extract_state(p_actor uuid,p_job uuid,p_material uuid,p_revision integer,p_hash text default null,p_pages jsonb default null,p_error text default null) returns void language plpgsql security invoker set search_path='' as $$
declare m public.academy_materials; j public.ai_jobs; pg jsonb; source_hash text; source_id text; begin
 select * into m from public.academy_materials where id=p_material for update;
 perform public.academy_material_authorized(p_actor,p_material,true);
 select * into j from public.ai_jobs where id=p_job and actor_id=p_actor and operation='extract_material' and status='running';
 if j.id is null or not j.scope->'lessonIds' ? m.lesson_id::text or not exists(select 1 from private.academy_material_uploads where material_id=m.id) then raise exception 'FORBIDDEN'; end if;
 if m.revision<>p_revision then raise exception 'CONFLICT'; end if;
 if m.extraction_status='ready' then return; end if;
 if p_hash is null then update public.academy_materials set extraction_status=case when p_error is null then 'processing' else 'failed' end,extraction_error=p_error where id=m.id; return; end if;
 if p_hash !~ '^[a-f0-9]{64}$' or jsonb_typeof(p_pages)<>'array' or jsonb_array_length(p_pages)>200 or pg_column_size(p_pages)>2097152 then raise exception 'INVALID_INPUT'; end if;
 if p_error is null and jsonb_array_length(p_pages)=0 then raise exception 'INVALID_INPUT'; end if;
 if p_error is not null and jsonb_array_length(p_pages)>0 then raise exception 'INVALID_INPUT'; end if;
 for pg in select value from jsonb_array_elements(p_pages) loop
  if (pg->>'page')::integer not between 1 and 200 or length(pg->>'text') not between 1 and 300000 or private.assessment_blank(pg->>'text') then raise exception 'INVALID_INPUT'; end if;
  source_hash:=encode(sha256(convert_to(pg->>'text','UTF8')),'hex'); source_id:='material:'||m.id::text||':'||m.lesson_version::text||':'||(pg->>'page')||':'||source_hash;
  insert into public.ai_material_sources(id,material_id,lesson_id,lesson_version,page,text,content_hash) values(source_id,m.id,m.lesson_id,m.lesson_version,(pg->>'page')::integer,pg->>'text',source_hash);
 end loop;
 update public.academy_materials set extraction_status=case when p_error is null then 'ready' when p_error in ('no_text','password_required') then 'needs_content' else 'failed' end,content_hash=p_hash,extracted_text=jsonb_build_object('pages',p_pages),extraction_error=p_error where id=m.id;
end $$;
do $$ declare signature text; begin
 foreach signature in array array['public.academy_material_upload(uuid,uuid,text,bigint)','public.academy_material_authorized(uuid,uuid,boolean)','public.academy_material_remove(uuid,uuid)','public.academy_material_extract_state(uuid,uuid,uuid,integer,text,jsonb,text)'] loop
  execute 'revoke all on function '||signature||' from public,anon,authenticated'; execute 'grant execute on function '||signature||' to service_role';
 end loop;
end $$;
-- Immutable source snapshots are writable only by extraction, not browser rows.
create function private.academy_material_source_immutable() returns trigger language plpgsql set search_path='' as $$ begin raise exception 'CONFLICT'; end $$;
create trigger immutable_material_source before update or delete on public.ai_material_sources for each row execute function private.academy_material_source_immutable();
create or replace function public.assessment_save_draft(p_actor uuid,p_doc jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare old public.assessment_drafts; v_id uuid; root uuid; rev integer; doc jsonb; parent uuid; s jsonb; text_value text; hash text; snap jsonb; material public.academy_materials; expected_id text;
begin
 v_id:=(p_doc->>'id')::uuid;
 perform pg_advisory_xact_lock(hashtextextended('assessment-draft:'||v_id::text,0));
 select * into old from public.assessment_drafts where id=v_id for update;
 if found and not private.assessment_teacher(p_actor,v_id) then raise exception 'FORBIDDEN'; end if;
 if old.id is not null and old.revision<>(p_doc->>'revision')::integer then raise exception 'CONFLICT'; end if;
 if old.id is null and (p_doc->>'revision')::integer<>0 then raise exception 'CONFLICT'; end if;
 if not public.academy_authorize_scope(p_actor,jsonb_build_object('courseId',p_doc->'courseId','classId',p_doc->'classId','lessonIds',p_doc->'lessonIds'),'teach') then raise exception 'FORBIDDEN'; end if;
 if pg_column_size(p_doc)>2097152 or jsonb_array_length(p_doc->'questions') not between 1 and 60 or jsonb_array_length(p_doc->'sources') not between 1 and 1000 then raise exception 'INVALID_INPUT'; end if;
 for s in select value from jsonb_array_elements(p_doc->'sources') loop
   if not p_doc->'lessonIds' ? (s->>'lessonId') then raise exception 'INVALID_INPUT'; end if;
   if s->>'materialId' is not null then
     select * into material from public.academy_materials where id=(s->>'materialId')::uuid and lesson_id=(s->>'lessonId')::uuid and lesson_version=(s->>'lessonVersion')::integer and extraction_status='ready' and removed_at is null and exists(select 1 from public.ai_material_sources verified where verified.material_id=academy_materials.id);
     if not found then raise exception 'INVALID_INPUT'; end if;
     select (value->>'text') into text_value from jsonb_array_elements(material.extracted_text->'pages') where (value->>'page')::integer=(s->>'page')::integer;
     hash:=encode(sha256(convert_to(text_value,'UTF8')),'hex');
     expected_id:='material:'||material.id::text||':'||material.lesson_version::text||':'||(s->>'page')||':'||hash;
   else
     select snapshot into snap from public.academy_lesson_versions where lesson_id=(s->>'lessonId')::uuid and version=(s->>'lessonVersion')::integer;
     if not found then raise exception 'INVALID_INPUT'; end if;
     text_value:=case when s->>'id' like '%:body:%' then (snap->>'body') when s->>'id' like '%:transcript:%' then (snap->>'transcript') else null end;
     hash:=encode(sha256(convert_to(text_value,'UTF8')),'hex');
     expected_id:='lesson:'||(s->>'lessonId')||':'||(s->>'lessonVersion')||':'||case when s->>'id' like '%:body:%' then 'body' else 'transcript' end||':'||hash;
   end if;
   if text_value is null or text_value='' or s->>'text' is distinct from text_value or s->>'contentHash' is distinct from hash or s->>'id' is distinct from expected_id then raise exception 'INVALID_INPUT'; end if;
 end loop;
 root:=coalesce(old.root_id,v_id); rev:=coalesce(old.revision,0)+1;
 if old.state in ('published','archived') then
   select id into parent from public.assessment_student_versions where draft_id=old.id;
   v_id:=gen_random_uuid(); rev:=1;
 end if;
 if (old.id is null or old.state not in ('published','archived')) and p_doc->>'state' not in ('draft','in_review') then raise exception 'INVALID_INPUT'; end if;
 doc:=p_doc||jsonb_build_object('id',v_id,'revision',rev,'state',case when old.state in ('published','archived') then 'draft' else p_doc->>'state' end,'parentVersionId',coalesce(parent,(old.doc->>'parentVersionId')::uuid),'origin',old.doc->'origin');
 insert into public.assessment_drafts(id,root_id,owner_id,course_id,class_id,revision,state,doc) values(v_id,root,coalesce(old.owner_id,p_actor),(doc->>'courseId')::uuid,(doc->>'classId')::uuid,rev,doc->>'state',doc)
 on conflict(id) do update set course_id=excluded.course_id,class_id=excluded.class_id,revision=excluded.revision,state=excluded.state,doc=excluded.doc,updated_at=clock_timestamp();
 return doc;
exception when invalid_text_representation or numeric_value_out_of_range or foreign_key_violation then raise exception 'INVALID_INPUT';
end $$;
commit;
