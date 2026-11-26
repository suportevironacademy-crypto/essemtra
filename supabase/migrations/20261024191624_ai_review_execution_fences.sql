begin;
-- Keep the old body internal; every exposed mutation now owns the job lease
-- under lock for the complete material/source transaction.
alter function public.academy_material_extract_state(uuid,uuid,uuid,integer,text,jsonb,text) set schema private;
create function public.academy_material_extract_state(p_actor uuid,p_job uuid,p_material uuid,p_revision integer,p_token uuid,p_hash text default null,p_pages jsonb default null,p_error text default null)
returns void language plpgsql security invoker set search_path='' as $$ begin
 perform public.ai_assert_job_execution(p_actor,p_job,p_token,true);
 perform private.academy_material_extract_state(p_actor,p_job,p_material,p_revision,p_hash,p_pages,p_error);
 perform public.ai_assert_job_execution(p_actor,p_job,p_token,true);
end $$;
revoke all on function public.academy_material_extract_state(uuid,uuid,uuid,integer,uuid,text,jsonb,text) from public,anon,authenticated;
grant execute on function public.academy_material_extract_state(uuid,uuid,uuid,integer,uuid,text,jsonb,text) to service_role;
commit;
