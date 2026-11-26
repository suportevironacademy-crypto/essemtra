begin;
-- Filter by delegated actor before applying the bound. The worker's service
-- client bypasses table RLS and must never discover the global index set.
create function public.ai_authorized_content_indexes(p_actor uuid,p_course uuid default null,p_limit integer default 101)
returns setof public.ai_content_indexes language plpgsql stable security invoker set search_path='' as $$ begin
 perform private.academy_assert_actor(p_actor);
 if p_limit not between 1 and 101 then raise exception 'INVALID_INPUT'; end if;
 return query select i.* from public.ai_content_indexes i
 where i.active and i.status='ready' and (p_course is null or i.course_id=p_course)
 and private.academy_course_access(p_actor,i.course_id,null,false)
 order by i.id limit p_limit;
end $$;
revoke all on function public.ai_authorized_content_indexes(uuid,uuid,integer) from public,anon,authenticated;
grant execute on function public.ai_authorized_content_indexes(uuid,uuid,integer) to service_role;
commit;
