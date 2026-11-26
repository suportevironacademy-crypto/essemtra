-- Stable plan IDs preserve existing subscriptions and their contracted monthly quotas.
-- Only the catalogue is updated; no subscription, checkout or scheduled lesson is rewritten.
ALTER TABLE public.academy_subscription_plans
 ADD COLUMN suggested_weekly integer NOT NULL DEFAULT 1 CHECK (suggested_weekly BETWEEN 1 AND 7),
 ADD COLUMN lesson_minutes integer NOT NULL DEFAULT 50 CHECK (lesson_minutes BETWEEN 1 AND 240),
 ADD COLUMN cta_label text NOT NULL DEFAULT 'Escolher plano' CHECK (length(trim(cta_label)) BETWEEN 1 AND 80),
 ADD COLUMN badge_label text NOT NULL DEFAULT 'Mais recomendado' CHECK (length(trim(badge_label)) BETWEEN 1 AND 80);
DO $$ BEGIN
 IF (SELECT count(*) FROM public.academy_subscription_plans WHERE id IN ('start','plus','pro')) <> 3 THEN
  RAISE EXCEPTION 'Expected Start, Plus and Pro catalogue IDs before updating Vyron plans';
 END IF;
END $$;
UPDATE public.academy_subscription_plans AS p SET
 name=v.name, tagline=v.tagline, monthly_cents=v.monthly_cents, annual_cents=v.annual_cents,
 monthly_live=v.monthly_live, suggested_weekly=v.suggested_weekly, lesson_minutes=50,
 cta_label=v.cta_label, badge_label='Mais recomendado', benefits=v.benefits,
 featured=v.featured, enabled=true, position=v.position
FROM (VALUES
 ('start','VYRON Start','Comece sua jornada',5990,65890,4,1,'Quero o Start',ARRAY[
  'Acesso aos 4 idiomas: Inglês, Espanhol, Francês e Italiano',
  'Aulas gravadas','Cursos de empreendedorismo','Acesso à Escola Norkut',
  'Atividades e provas periódicas','Avaliações corrigidas e entregues ao aluno','Acompanhamento do desempenho'
 ],false,1),
 ('plus','VYRON Pro','Evolua mais rápido',8990,98890,8,2,'Quero o Pro',ARRAY[
  'Acesso aos 4 idiomas: Inglês, Espanhol, Francês e Italiano',
  'Aulas gravadas','Cursos de empreendedorismo','Acesso à Escola Norkut',
  'Atividades e provas periódicas','Avaliações corrigidas e entregues ao aluno','Acompanhamento do desempenho'
 ],true,2),
 ('pro','VYRON Premium','Alcance o seu máximo',13990,153890,12,3,'Quero o Premium',ARRAY[
  'Acesso aos 4 idiomas: Inglês, Espanhol, Francês e Italiano',
  'Aulas gravadas','Cursos de empreendedorismo','Acesso à Escola Norkut','Aulas de Inteligência Artificial',
  'Atividades e provas periódicas','Avaliações corrigidas e entregues ao aluno','Acompanhamento do desempenho'
 ],false,3)
) AS v(id,name,tagline,monthly_cents,annual_cents,monthly_live,suggested_weekly,cta_label,benefits,featured,position)
WHERE p.id=v.id;
;
