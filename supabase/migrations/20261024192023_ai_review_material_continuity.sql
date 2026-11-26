begin;
alter table public.academy_materials drop constraint academy_materials_storage_path_key;
alter table public.academy_materials add constraint academy_material_version_path unique(lesson_id,lesson_version,storage_path);
create index academy_material_blob_path on public.academy_materials(storage_path) where storage_path is not null;

-- A new binding references the same one-use, immutable blob. Old bindings and
-- source snapshots stay intact for published assessments and provenance.
create function private.academy_carry_materials() returns trigger language plpgsql security invoker set search_path='' as $$
declare m public.academy_materials; next_id uuid; begin
 if new.version<=1 then return new; end if;
 for m in select prior.* from public.academy_materials prior
 join private.academy_material_uploads u on u.material_id=prior.id
 where prior.lesson_id=new.lesson_id and prior.lesson_version=new.version-1 and prior.removed_at is null for update of prior loop
  next_id:=gen_random_uuid();
  insert into public.academy_materials(id,lesson_id,lesson_version,storage_path,mime_type,size_bytes,content_hash,extraction_status,extracted_text,extraction_error)
  values(next_id,m.lesson_id,new.version,m.storage_path,m.mime_type,m.size_bytes,m.content_hash,
   case when m.extraction_status='processing' then 'pending' else m.extraction_status end,m.extracted_text,m.extraction_error);
  insert into private.academy_material_uploads(material_id,created_by)
  select next_id,created_by from private.academy_material_uploads where material_id=m.id;
  if m.extraction_status='ready' then
   insert into public.ai_material_sources(id,material_id,lesson_id,lesson_version,page,text,content_hash)
   select 'material:'||next_id::text||':'||new.version::text||':'||s.page::text||':'||s.content_hash,next_id,m.lesson_id,new.version,s.page,s.text,s.content_hash
   from public.ai_material_sources s where s.material_id=m.id;
  end if;
 end loop;
 return new;
end $$;
revoke all on function private.academy_carry_materials() from public,anon,authenticated;
create trigger carry_versioned_materials after insert on public.academy_lesson_versions for each row execute function private.academy_carry_materials();

-- Serialize issuing an upload binding with lesson publication/version changes.
create or replace function public.academy_material_upload(p_actor uuid,p_lesson uuid,p_mime text,p_size bigint) returns public.academy_materials language plpgsql security invoker set search_path='' as $$
declare l public.academy_lessons; m public.academy_materials; mid uuid:=gen_random_uuid(); begin
 select * into l from public.academy_lessons where id=p_lesson for update;
 if not found or not public.academy_authorize_scope(p_actor,jsonb_build_object('courseId',l.course_id,'classId',l.class_id,'lessonIds',jsonb_build_array(l.id)),'teach') then raise exception 'FORBIDDEN'; end if;
 if p_mime not in ('application/pdf','text/plain') or p_size not between 1 and 20971520 then raise exception 'INVALID_INPUT'; end if;
 insert into public.academy_materials(id,lesson_id,lesson_version,storage_path,mime_type,size_bytes) values(mid,l.id,l.version,l.id::text||'/'||mid::text||case when p_mime='application/pdf' then '/document.pdf' else '/document.txt' end,p_mime,p_size) returning * into m;
 insert into private.academy_material_uploads(material_id,created_by) values(mid,p_actor); return m;
end $$;
commit;
