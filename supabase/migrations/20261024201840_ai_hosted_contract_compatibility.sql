begin;
-- Preserve the hosted admin-only rule for legacy records across the server
-- adapter as well as direct REST. Canonical versioned authoring is unchanged.
alter function public.academy_save_legacy(uuid,jsonb) set schema private;
alter function public.academy_remove_legacy(uuid,text) set schema private;
revoke all on function private.academy_save_legacy(uuid,jsonb),private.academy_remove_legacy(uuid,text) from public,anon,authenticated;
grant execute on function private.academy_save_legacy(uuid,jsonb),private.academy_remove_legacy(uuid,text) to service_role;
create function public.academy_save_legacy(p_actor uuid,p_doc jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$ begin
 perform private.academy_assert_actor(p_actor);
 if not public.has_role(p_actor,'admin') then raise exception 'FORBIDDEN'; end if;
 return private.academy_save_legacy(p_actor,p_doc);
end $$;
create function public.academy_remove_legacy(p_actor uuid,p_assessment text) returns void language plpgsql security invoker set search_path='' as $$ begin
 perform private.academy_assert_actor(p_actor);
 if not public.has_role(p_actor,'admin') then raise exception 'FORBIDDEN'; end if;
 perform private.academy_remove_legacy(p_actor,p_assessment);
end $$;
revoke all on function public.academy_save_legacy(uuid,jsonb),public.academy_remove_legacy(uuid,text) from public,anon,authenticated;
grant execute on function public.academy_save_legacy(uuid,jsonb),public.academy_remove_legacy(uuid,text) to service_role;

-- Use the actual hosted subscription when present. Catalogue prices do not
-- prove a historic payment; that field remains unknown in assistant facts.
alter function public.ai_support_context(uuid,boolean,text[]) set schema private;
create function public.ai_support_context(p_actor uuid,p_master boolean default true,p_sections text[] default array['enrollments','plans','progress','grades','nextLessons'])
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare result jsonb; plan jsonb; begin
 result:=private.ai_support_context(p_actor,p_master,p_sections);
 if 'plans'=any(p_sections) and result->'plans'->>'state'<>'not_permitted' then
  select jsonb_build_array(jsonb_build_object('id',p.id,'title',p.name,'priceCents',null,'currency','BRL',
   'active',s.status in ('active','trialing') and s.current_period_start<=clock_timestamp() and s.current_period_end>clock_timestamp())) into plan
  from public.academy_subscriptions s join public.academy_subscription_plans p on p.id=s.plan_id where s.user_id=p_actor;
  if plan is not null then result:=jsonb_set(result,'{plans}',jsonb_build_object('state','available','data',plan)); end if;
 end if;
 return result;
end $$;
revoke all on function public.ai_support_context(uuid,boolean,text[]) from public,anon,authenticated;
grant execute on function public.ai_support_context(uuid,boolean,text[]) to service_role;
commit;
