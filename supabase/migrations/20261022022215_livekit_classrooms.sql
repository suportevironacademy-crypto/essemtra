-- Existing rooms remain the class/booking source; sessions add delivery and recordings.
alter table public.rooms add column if not exists course_id uuid references public.academy_records(id);
alter table public.rooms add column if not exists lesson_id uuid references public.academy_records(id);
create table public.academy_live_sessions (
 id uuid primary key default gen_random_uuid(), room_id text not null unique references public.rooms(id),
 course_id uuid not null references public.academy_records(id),
 lesson_id uuid not null unique references public.academy_records(id),
 teacher_id uuid not null references auth.users(id),
 livekit_room_name text not null unique,
 status text not null default 'scheduled' check(status in('scheduled','live','ending','processing_recording','completed','recording_ready','cancelled')),
 recording_status text not null default 'starting' check(recording_status in('disabled','starting','active','processing','ready','failed')),
 egress_id text unique, recording_bucket text not null, storage_path text not null,
 recording_duration numeric not null default 0, recording_bytes bigint not null default 0,
 minimum_minutes int not null default 15 check(minimum_minutes between 1 and 240),
 layout text not null default 'speaker', transcript text not null default '' check(length(transcript)<=100000),
 exercise_id text references public.assessments(id),
 started_at timestamptz, ended_at timestamptz, processed_at timestamptz,
 operation_id uuid not null default gen_random_uuid(), operation_expires_at timestamptz,
 last_error text, created_at timestamptz not null default now()
);
create index academy_live_course on public.academy_live_sessions(course_id,teacher_id);
create index academy_live_status on public.academy_live_sessions(status,created_at);
create table public.academy_live_participants (
 id uuid primary key default gen_random_uuid(),
 live_session_id uuid not null references public.academy_live_sessions(id) on delete cascade,
 user_id uuid not null references auth.users(id),
 participant_sid text not null,
 role text not null check(role in('teacher','student')),
 joined_at timestamptz not null, left_at timestamptz,
 duration_seconds int not null default 0 check(duration_seconds>=0),
 unique(live_session_id,participant_sid),
 check(left_at is null or left_at>=joined_at)
);
create index academy_live_attendance_user on public.academy_live_participants(user_id,live_session_id);
alter table public.academy_live_sessions enable row level security;
alter table public.academy_live_participants enable row level security;
revoke all on public.academy_live_sessions, public.academy_live_participants from anon, authenticated;
grant select on public.academy_live_sessions, public.academy_live_participants to authenticated;
grant all on public.academy_live_sessions, public.academy_live_participants to service_role;
create policy live_sessions_read on public.academy_live_sessions for select to authenticated using (
 teacher_id=(select auth.uid()) or exists(select 1 from public.user_roles where user_id=(select auth.uid()) and role='admin')
 or exists(select 1 from public.academy_enrollments e join public.academy_records c on c.id=e.course_id
 join public.academy_records l on l.id=academy_live_sessions.lesson_id
 where e.student_id=(select auth.uid()) and e.teacher_id=academy_live_sessions.teacher_id
 and e.course_id=academy_live_sessions.course_id and e.status in('active','completed')
 and c.published and l.published)
);
create policy live_attendance_read on public.academy_live_participants for select to authenticated using (
 user_id=(select auth.uid()) or exists(select 1 from public.academy_live_sessions s where s.id=live_session_id and
 (s.teacher_id=(select auth.uid()) or exists(select 1 from public.user_roles where user_id=(select auth.uid()) and role='admin')))
);
create schema if not exists private;
revoke all on schema private from public,anon;
grant usage on schema private to authenticated;
grant usage on schema private to service_role;
create table private.livekit_configuration (
 singleton boolean primary key default true check(singleton), vault_id uuid,
 last_webhook_at timestamptz, last_check_at timestamptz, last_check jsonb not null default '{}'
);
alter table private.livekit_configuration enable row level security;
create table private.livekit_events(
 id text primary key, event text not null, session_id uuid references public.academy_live_sessions(id) on delete cascade,
 event_at timestamptz not null, received_at timestamptz not null default now()
);
alter table private.livekit_events enable row level security;
create or replace function private.livekit_config(action text, patch jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $$
declare row private.livekit_configuration; doc jsonb; sid uuid;
begin
 insert into private.livekit_configuration(singleton) values(true) on conflict do nothing;
 select * into row from private.livekit_configuration where singleton for update;
 if row.vault_id is null then
  doc:=jsonb_build_object('settings',jsonb_build_object('enabled',false,'automaticRecording',true,'url','','bucket','vyron-live-recordings','region','','endpoint','','layout','speaker','minimumMinutes',15),
    'credentials',jsonb_build_object('cronSecret',gen_random_uuid()::text||gen_random_uuid()::text));
  select vault.create_secret(doc::text,'vyron_livekit_configuration','Server-only LiveKit configuration') into sid;
  update private.livekit_configuration set vault_id=sid where singleton;
 else select decrypted_secret::jsonb into doc from vault.decrypted_secrets where id=row.vault_id; sid:=row.vault_id;
 end if;
 if action='save' then
  doc:=jsonb_build_object('settings',coalesce(doc->'settings','{}')||coalesce(patch->'settings','{}'),
    'credentials',coalesce(doc->'credentials','{}')||coalesce(patch->'credentials','{}'));
  perform vault.update_secret(sid,doc::text);
  update private.livekit_configuration set last_check_at=null,last_check='{}' where singleton;
 elsif action='report' then
  update private.livekit_configuration set last_check_at=now(),last_check=patch where singleton;
 elsif action='webhook' then
  update private.livekit_configuration set last_webhook_at=now() where singleton;
 elsif action<>'read' then raise exception 'Invalid configuration action';
 end if;
 select * into row from private.livekit_configuration where singleton;
 return doc||jsonb_build_object('lastWebhookAt',row.last_webhook_at,'lastCheckAt',row.last_check_at,'lastCheck',row.last_check);
end $$;
revoke all on function private.livekit_config(text,jsonb) from public,anon,authenticated;
grant execute on function private.livekit_config(text,jsonb) to service_role;
create or replace function public.vyron_livekit_config(action text,patch jsonb default '{}')
returns jsonb language sql security invoker set search_path='' as $$select private.livekit_config(action,patch)$$;
revoke all on function public.vyron_livekit_config(text,jsonb) from public,anon,authenticated;
grant execute on function public.vyron_livekit_config(text,jsonb) to service_role;
create or replace function public.vyron_livekit_begin(actor uuid,target_room text,min_minutes int,recording boolean,bucket text,recording_layout text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare r public.rooms; c public.academy_records; l public.academy_records; s public.academy_live_sessions; sid uuid:=gen_random_uuid(); admin boolean;
begin
 select exists(select 1 from public.user_roles where user_id=actor and role='admin') into admin;
 select * into r from public.rooms where id=target_room for update;
 if not found or r.owner_id is null or (not admin and (r.owner_id<>actor or not exists(select 1 from public.user_roles where user_id=actor and role='professor'))) then raise exception 'Você não possui acesso a esta aula.'; end if;
 select * into s from public.academy_live_sessions where room_id=r.id;
 if found then
  if s.status='live' then return jsonb_build_object('session',to_jsonb(s),'claimed',false); end if;
  if s.status<>'scheduled' then raise exception 'Esta aula já foi encerrada.'; end if;
  if s.operation_expires_at>now() then return jsonb_build_object('session',to_jsonb(s),'claimed',false); end if;
  update public.academy_live_sessions set operation_id=gen_random_uuid(),livekit_room_name='vyron_'||replace(id::text,'-','')||'_'||replace(gen_random_uuid()::text,'-',''),egress_id=null,operation_expires_at=now()+interval '90 seconds',last_error=null where id=s.id returning * into s;
  return jsonb_build_object('session',to_jsonb(s),'claimed',true);
 end if;
 if r.closed then raise exception 'Esta sala está fechada.'; end if;
 if r.date_label !~ '^\d{4}-\d{2}-\d{2}$' or r.time !~ '^\d{2}:\d{2}$' then raise exception 'Configure a data e o horário da aula.'; end if;
 if ((r.date_label||' '||r.time)::timestamp at time zone 'America/Sao_Paulo')+make_interval(mins=>r.duration_minutes)<now() then raise exception 'Atualize o horário antes de iniciar esta aula.'; end if;
 select * into c from public.academy_records where id=r.course_id and kind='courses' and published;
 if not found or c.owner_id<>r.owner_id or (c.data->>'lang') is distinct from r.lang or (c.data->>'level') is distinct from r.level then raise exception 'Vincule a sala a um curso publicado do professor com o mesmo idioma e nível.'; end if;
 if r.lesson_id is null then
  insert into public.academy_records(kind,title,owner_id,published,data)
  values('lessons',coalesce(nullif(r.theme,''),'Aula ao vivo'),r.owner_id,true,jsonb_build_object('courseId',c.id::text,'liveRoomId',r.id,'videoUrl','','description',coalesce(r.descr,''))) returning * into l;
  update public.rooms set lesson_id=l.id where id=r.id;
 else
  select * into l from public.academy_records where id=r.lesson_id and kind='lessons' and published and owner_id=r.owner_id and data->>'courseId'=c.id::text;
  if not found then raise exception 'Aula não pertence a este curso.'; end if;
  update public.academy_records set data=data||jsonb_build_object('liveRoomId',r.id) where id=l.id;
 end if;
 insert into public.academy_live_sessions(id,room_id,course_id,lesson_id,teacher_id,livekit_room_name,minimum_minutes,recording_status,recording_bucket,storage_path,layout,operation_expires_at)
 values(sid,r.id,c.id,l.id,r.owner_id,'vyron_'||replace(sid::text,'-',''),min_minutes,case when recording then 'starting' else 'disabled' end,bucket,'courses/'||c.id||'/classes/'||r.id||'/recordings/'||sid||'.mp4',recording_layout,now()+interval '90 seconds') returning * into s;
 return jsonb_build_object('session',to_jsonb(s),'claimed',true);
end $$;
revoke all on function public.vyron_livekit_begin(uuid,text,int,boolean,text,text) from public,anon,authenticated;
grant execute on function public.vyron_livekit_begin(uuid,text,int,boolean,text,text) to service_role;
create or replace function private.livekit_complete_attendance(sid uuid,student uuid)
returns void language plpgsql security definer set search_path='' as $$
declare s public.academy_live_sessions;
begin
 select * into s from public.academy_live_sessions where id=sid;
 if exists(select 1 from public.academy_enrollments where student_id=student and course_id=s.course_id and teacher_id=s.teacher_id and status in('active','completed'))
 and (select coalesce(sum(duration_seconds),0) from public.academy_live_participants where live_session_id=sid and user_id=student and role='student')>=s.minimum_minutes*60 then
  insert into public.academy_progress(user_id,lesson_id) values(student,s.lesson_id) on conflict do nothing;
 end if;
end $$;
revoke all on function private.livekit_complete_attendance(uuid,uuid) from public,anon,authenticated;
create or replace function public.vyron_livekit_event(payload jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare s public.academy_live_sessions; event_at timestamptz:=(payload->>'at')::timestamptz; who uuid; joined timestamptz; member_role text; u uuid;
begin
 select * into s from public.academy_live_sessions where livekit_room_name=payload->>'room' for update;
 if not found then return '{"ignored":true}'::jsonb; end if;
 insert into private.livekit_events(id,event,session_id,event_at) values(payload->>'id',payload->>'event',s.id,event_at) on conflict do nothing;
 if not found then return '{"duplicate":true}'::jsonb; end if;
 if payload->>'event' in('participant_joined','participant_left','participant_active') then
  if coalesce(payload->>'identity','') !~ '^[a-fA-F0-9-]{36}$' then return '{"ignored":true}'::jsonb; end if;
  who:=(payload->>'identity')::uuid;
  if not exists(select 1 from public.profiles where id=who) then return '{"ignored":true}'::jsonb; end if;
  member_role:=case when who=s.teacher_id then 'teacher' else 'student' end;
  if member_role='student' and not exists(select 1 from public.academy_enrollments where student_id=who and course_id=s.course_id and teacher_id=s.teacher_id and status in('active','completed')) then return '{"ignored":true}'::jsonb; end if;
  joined:=least(coalesce((payload->>'joinedAt')::timestamptz,event_at),event_at);
  if payload->>'event'='participant_joined' and s.ended_at is null then
   insert into public.academy_live_participants(live_session_id,user_id,participant_sid,role,joined_at)
   values(s.id,who,payload->>'sid',member_role,joined)
   on conflict(live_session_id,participant_sid) do update set joined_at=least(academy_live_participants.joined_at,excluded.joined_at);
  elsif payload->>'event'='participant_active' and s.ended_at is null then
   insert into public.academy_live_participants(live_session_id,user_id,participant_sid,role,joined_at,duration_seconds)
   values(s.id,who,payload->>'sid',member_role,joined,greatest(0,extract(epoch from event_at-joined)::int))
   on conflict(live_session_id,participant_sid) do update set
    duration_seconds=greatest(academy_live_participants.duration_seconds,greatest(0,extract(epoch from event_at-academy_live_participants.joined_at)::int))
    where academy_live_participants.left_at is null;
   perform private.livekit_complete_attendance(s.id,who);
  elsif payload->>'event'='participant_left' then
   insert into public.academy_live_participants(live_session_id,user_id,participant_sid,role,joined_at,left_at,duration_seconds)
   values(s.id,who,payload->>'sid',member_role,joined,greatest(joined,least(event_at,coalesce(s.ended_at,event_at))),
    greatest(0,extract(epoch from least(event_at,coalesce(s.ended_at,event_at))-joined)::int))
   on conflict(live_session_id,participant_sid) do update set
    left_at=greatest(academy_live_participants.joined_at,least(event_at,coalesce(s.ended_at,event_at))),
    duration_seconds=greatest(0,extract(epoch from least(event_at,coalesce(s.ended_at,event_at))-academy_live_participants.joined_at)::int);
   perform private.livekit_complete_attendance(s.id,who);
  end if;
 elsif payload->>'event'='room_finished' then
  update public.academy_live_sessions set ended_at=coalesce(ended_at,event_at),
   status=case when recording_status='ready' then 'recording_ready' when recording_status in('starting','active','processing') then 'processing_recording' else 'completed' end
   where id=s.id and status<>'cancelled';
  update public.rooms set live=false,closed=true where id=s.room_id;
  update public.academy_live_participants set left_at=greatest(joined_at,event_at),
   duration_seconds=greatest(0,extract(epoch from event_at-joined_at)::int) where live_session_id=s.id and left_at is null;
  for u in select distinct user_id from public.academy_live_participants where live_session_id=s.id and role='student' loop perform private.livekit_complete_attendance(s.id,u); end loop;
 elsif payload->>'event' in('egress_started','egress_updated','egress_ended') then
  if s.egress_id is not null and s.egress_id<>payload->>'egressId' then return '{"ignored":true}'::jsonb; end if;
  if s.recording_status='ready' then return '{"terminal":true}'::jsonb; end if;
  update public.academy_live_sessions set egress_id=payload->>'egressId',
   recording_status=case when payload->>'recordingState'='ready' then 'ready' when payload->>'recordingState'='failed' then 'failed' when s.ended_at is not null then 'processing' else 'active' end,
   status=case when payload->>'recordingState'='ready' and s.ended_at is not null then 'recording_ready' when payload->>'recordingState'='failed' and s.ended_at is not null then 'completed' else status end,
   processed_at=case when payload->>'recordingState'='ready' then now() else processed_at end,
   recording_duration=coalesce((payload->>'duration')::numeric,recording_duration),
   recording_bytes=coalesce((payload->>'bytes')::bigint,recording_bytes),
   last_error=case when payload->>'recordingState'='failed' then 'Não foi possível concluir a gravação. Consulte o administrador.' else null end
   where id=s.id;
 end if;
 return '{"ok":true}'::jsonb;
end $$;
revoke all on function public.vyron_livekit_event(jsonb) from public,anon,authenticated;
grant execute on function public.vyron_livekit_event(jsonb) to service_role;
grant select,insert,update on private.livekit_events to service_role;
grant execute on function private.livekit_complete_attendance(uuid,uuid) to service_role;
-- Direct REST calls cannot bypass live attendance requirements.
create or replace function private.check_live_lesson_completion()
returns trigger language plpgsql security definer set search_path='' as $$
declare s public.academy_live_sessions;
begin
 select * into s from public.academy_live_sessions where lesson_id=new.lesson_id;
 if found and s.recording_status<>'ready' and
 (select coalesce(sum(duration_seconds),0) from public.academy_live_participants where live_session_id=s.id and user_id=new.user_id and role='student')<s.minimum_minutes*60
 then raise exception 'Participe pelo tempo mínimo da aula ou aguarde a gravação disponível.'; end if;
 return new;
end $$;
revoke all on function private.check_live_lesson_completion() from public,anon,authenticated;
create trigger check_live_lesson_completion before insert or update on public.academy_progress for each row execute function private.check_live_lesson_completion();
-- Private playback only: students never receive public object URLs or storage credentials.
insert into storage.buckets(id,name,public) values('vyron-live-recordings','vyron-live-recordings',false) on conflict(id) do nothing;
CREATE OR REPLACE FUNCTION public.save_academy_room(room_doc jsonb) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE rid text:=room_doc->>'id'; cap integer:=(room_doc->>'capacity')::integer;
 cid uuid:=nullif(room_doc->>'courseId','')::uuid; lid uuid:=nullif(room_doc->>'lessonId','')::uuid; owner uuid; previous public.rooms; starts timestamptz; duration integer:=coalesce((room_doc->>'durationMinutes')::integer,60);
BEGIN
 IF auth.uid() IS NULL OR NOT(public.has_role(auth.uid(),'professor') OR public.has_role(auth.uid(),'admin')) THEN RAISE EXCEPTION 'Acesso não permitido'; END IF;
 SELECT * INTO previous FROM public.rooms WHERE id=rid FOR UPDATE;
 IF length(rid) NOT BETWEEN 1 AND 40 OR cap NOT BETWEEN 1 AND 20 OR duration NOT BETWEEN 15 AND 240 THEN RAISE EXCEPTION 'Dados inválidos'; END IF;
 IF previous.id IS NOT NULL AND previous.owner_id<>auth.uid() AND NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'Acesso não permitido'; END IF;
 owner:=coalesce(previous.owner_id,auth.uid());
 IF nullif(room_doc->>'teacherId','') IS NOT NULL THEN
  IF NOT public.has_role(auth.uid(),'admin') AND (room_doc->>'teacherId')::uuid<>auth.uid() THEN RAISE EXCEPTION 'Professor inválido'; END IF;
  owner:=(room_doc->>'teacherId')::uuid;
 END IF;
 IF NOT(public.has_role(owner,'professor') OR public.has_role(owner,'admin')) THEN RAISE EXCEPTION 'Professor inválido'; END IF;
 IF previous.id IS NOT NULL AND owner IS DISTINCT FROM previous.owner_id AND EXISTS(SELECT 1 FROM public.bookings WHERE room_id=rid) THEN RAISE EXCEPTION 'Não troque o professor de uma sala com reservas'; END IF;

 IF NOT(room_doc ? 'courseId') THEN cid:=previous.course_id; END IF;
 IF NOT(room_doc ? 'lessonId') THEN lid:=previous.lesson_id; END IF;
 IF EXISTS(SELECT 1 FROM public.academy_live_sessions WHERE room_id=rid) AND (cid IS DISTINCT FROM previous.course_id OR lid IS DISTINCT FROM previous.lesson_id OR owner IS DISTINCT FROM previous.owner_id) THEN RAISE EXCEPTION 'Mantenha o curso, a aula e o professor da transmissão existente'; END IF;
 IF cid IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.academy_records c WHERE c.id=cid AND c.kind='courses' AND c.published AND c.owner_id=owner AND c.data->>'lang'=room_doc->>'lang' AND c.data->>'level'=room_doc->>'level') THEN RAISE EXCEPTION 'Selecione um curso publicado do professor, com o mesmo idioma e nível'; END IF;
 IF lid IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.academy_records l WHERE l.id=lid AND l.kind='lessons' AND l.published AND l.owner_id=owner AND l.data->>'courseId'=cid::text) THEN RAISE EXCEPTION 'Selecione uma aula publicada deste curso'; END IF;
 IF previous.seats>cap THEN RAISE EXCEPTION 'Capacidade menor que as reservas existentes'; END IF;
 starts:=private.notification_room_start(room_doc->>'date',room_doc->>'time');
 IF starts IS NULL THEN RAISE EXCEPTION 'Informe data e horário válidos'; END IF;
 IF coalesce((room_doc->>'live')::boolean,false) AND (coalesce((room_doc->>'closed')::boolean,false) OR starts+duration*interval '1 minute'<=now()) THEN RAISE EXCEPTION 'Uma sala fechada ou encerrada não pode ficar ao vivo'; END IF;
 INSERT INTO public.rooms(id,owner_id,lang,level,theme,descr,prof,date_label,time,capacity,seats,live,custom,closed,duration_minutes,teacher_photo_url,teacher_level,course_id,lesson_id)
 VALUES(rid,owner,room_doc->>'lang',room_doc->>'level',room_doc->>'theme',room_doc->>'desc',
 (SELECT display_name FROM public.profiles WHERE id=owner),room_doc->>'date',room_doc->>'time',cap,0,coalesce((room_doc->>'live')::boolean,false),true,
 coalesce((room_doc->>'closed')::boolean,false),duration,coalesce(room_doc->>'teacherPhoto',''),left(coalesce(room_doc->>'teacherLevel',''),80),cid,lid)
 ON CONFLICT(id) DO UPDATE SET owner_id=EXCLUDED.owner_id,prof=EXCLUDED.prof,lang=EXCLUDED.lang,level=EXCLUDED.level,theme=EXCLUDED.theme,descr=EXCLUDED.descr,date_label=EXCLUDED.date_label,time=EXCLUDED.time,capacity=EXCLUDED.capacity,live=EXCLUDED.live,closed=EXCLUDED.closed,duration_minutes=EXCLUDED.duration_minutes,teacher_photo_url=EXCLUDED.teacher_photo_url,teacher_level=EXCLUDED.teacher_level,course_id=EXCLUDED.course_id,lesson_id=EXCLUDED.lesson_id;
 IF coalesce(room_doc->>'meetingUrl','')<>'' THEN
  INSERT INTO public.academy_meetings(room_id,url) VALUES(rid,room_doc->>'meetingUrl') ON CONFLICT(room_id) DO UPDATE SET url=EXCLUDED.url;
 ELSE DELETE FROM public.academy_meetings WHERE room_id=rid; END IF;
END $$;
-- A scheduled server call reconciles missing webhooks and closes abandoned broadcasts.
create or replace function private.run_livekit_maintenance() returns void
language plpgsql security definer set search_path='' as $$
declare doc jsonb; key text;
begin
 if not exists(select 1 from public.academy_live_sessions where status in('live','ending','processing_recording')) then return; end if;
 select v.decrypted_secret::jsonb into doc from private.livekit_configuration c join vault.decrypted_secrets v on v.id=c.vault_id where c.singleton;
 if not coalesce((doc->'settings'->>'enabled')::boolean,false) then return; end if;
 key:=doc->'credentials'->>'cronSecret';
 perform net.http_post(url:='https://vyron-academy.vercel.app/api/livekit/maintenance',
  headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||key),body:='{}'::jsonb,timeout_milliseconds:=30000);
 delete from private.livekit_events where received_at<now()-interval '90 days';
end $$;
revoke all on function private.run_livekit_maintenance() from public,anon,authenticated;
do $$begin
 if to_regnamespace('cron') is not null then
  perform cron.schedule('vyron-livekit-maintenance','* * * * *','select private.run_livekit_maintenance()');
 end if;
end $$;
CREATE OR REPLACE FUNCTION public.reserve_room_seat() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF auth.uid() IS NULL OR NEW.student_key<>auth.uid()::text THEN RAISE EXCEPTION 'Conta inválida'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.rooms r WHERE r.id=NEW.room_id AND
 (public.has_role(auth.uid(),'admin') OR EXISTS(SELECT 1 FROM public.academy_enrollments e JOIN public.academy_records c ON c.id=e.course_id
 WHERE e.student_id=auth.uid() AND e.status='active' AND e.teacher_id=r.owner_id AND (r.course_id IS NULL OR e.course_id=r.course_id) AND c.data->>'lang'=r.lang AND c.data->>'level'=r.level))) THEN RAISE EXCEPTION 'Sala não vinculada à sua matrícula'; END IF;
 UPDATE public.rooms r SET seats=seats+1 WHERE id=NEW.room_id AND seats<capacity AND NOT closed
 AND (private.notification_room_start(date_label,time) IS NULL OR private.notification_room_start(date_label,time)+duration_minutes*interval '1 minute'>now());
 IF NOT FOUND THEN RAISE EXCEPTION 'Sala sem vagas, fechada ou encerrada'; END IF;
 RETURN NEW;
END $$;
-- Keep immutable class ownership/course links even through direct REST writes.
create or replace function private.keep_live_room_links() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if (new.owner_id is distinct from old.owner_id or new.course_id is distinct from old.course_id or new.lesson_id is distinct from old.lesson_id)
 and exists(select 1 from public.academy_live_sessions where room_id=old.id) then
  raise exception 'Mantenha o curso, a aula e o professor da transmissão existente';
 end if;
 return new;
end $$;
revoke all on function private.keep_live_room_links() from public,anon,authenticated;
create trigger keep_live_room_links before update on public.rooms for each row execute function private.keep_live_room_links();
