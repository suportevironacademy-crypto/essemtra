-- ============================================================================
-- ESSENTRA — SEED DO CURSO PRINCIPAL (opcional, rodar DEPOIS da migration)
-- ============================================================================
-- Cria o curso "O Fim do Abandono de Si" com os 6 módulos do Método RECOMEÇO
-- e 4 aulas de exemplo por módulo (24 aulas), publicadas e sem vídeo —
-- o admin cadastra os vídeos/capas reais pela interface.
--
-- COMO USAR:
-- 1. Aplique primeiro a migration (20261124120000_essentra_schema.sql).
-- 2. Rode ESTE arquivo no SQL Editor do Supabase.
-- 3. O curso nasce publicado; as aulas ficam visíveis no catálogo.
--    * Atenção: aulas sem vídeo mostram o aviso "ainda não possui vídeo" no
--      player — comportamento esperado até o admin cadastrar os vídeos.
--
-- IDEMPOTENTE: rodar novamente não duplica (verificação por slug/título).
-- ============================================================================

-- 1. Curso principal -------------------------------------------------------
INSERT INTO public.academy_courses (id, slug, title, language, level, description, status)
VALUES (
  '11111111-1111-4111-8111-111111111111',
  'o-fim-do-abandono-de-si',
  'O Fim do Abandono de Si',
  'Reconstrução Emocional',
  'Todos os níveis',
  'Um programa de 30 dias para mulheres que se perderam tentando ser amadas. ' ||
  'Pelo Método RECOMEÇO, você vai reconhecer os padrões que te afastaram de você mesma, ' ||
  'reconstruir sua autoestima e aprender a se priorizar — com aulas semanais, ' ||
  'exercícios práticos, diário guiado e acompanhamento da EVA.',
  'published'
)
ON CONFLICT (id) DO NOTHING;

-- 2. Turma ativa do curso --------------------------------------------------
INSERT INTO public.academy_classes (id, course_id, title, status)
VALUES (
  '22222222-2222-4222-8222-222222222222',
  '11111111-1111-4111-8111-111111111111',
  'Turma RECOMEÇO 01',
  'active'
)
ON CONFLICT (id) DO NOTHING;

-- 3. Módulos do Método RECOMEÇO (6) ----------------------------------------
INSERT INTO public.academy_modules (id, course_id, title, position)
VALUES
  ('a0000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'Quando você deixou de ser prioridade', 0),
  ('a0000000-0000-4000-8000-000000000002', '11111111-1111-4111-8111-111111111111', 'As marcas da rejeição', 1),
  ('a0000000-0000-4000-8000-000000000003', '11111111-1111-4111-8111-111111111111', 'Quando amar se transforma em dependência', 2),
  ('a0000000-0000-4000-8000-000000000004', '11111111-1111-4111-8111-111111111111', 'Aprendendo a se posicionar', 3),
  ('a0000000-0000-4000-8000-000000000005', '11111111-1111-4111-8111-111111111111', 'Reconstruindo a vida sentimental', 4),
  ('a0000000-0000-4000-8000-000000000006', '11111111-1111-4111-8111-111111111111', 'Uma nova relação com você mesma', 5)
ON CONFLICT (id) DO NOTHING;

-- 4. Aulas de exemplo (4 por módulo = 24) ----------------------------------
-- Todas publicadas, kind=recorded, sem vídeo (o admin cadastra via editor).
INSERT INTO public.academy_lessons (id, course_id, module_id, class_id, kind, title, body, status, position)
SELECT
  'b' || lpad(m.position::text, 2, '0') || lpad(l.idx::text, 2, '0') || '-0000-4000-8000-000000000000',
  m.course_id,
  m.id,
  '22222222-2222-4222-8222-222222222222',
  'recorded',
  'Aula ' || (l.idx + 1) || ' — ' || m.title,
  'Conteúdo desta aula será cadastrado pelo mentor. Use este espaço para o texto de apoio, reflexões e o roteiro do vídeo.',
  'published',
  l.idx
FROM public.academy_modules m
CROSS JOIN (SELECT generate_series(0, 3) AS idx) l
WHERE m.course_id = '11111111-1111-4111-8111-111111111111'
ON CONFLICT (id) DO NOTHING;

-- 5. Versões iniciais das aulas (exigidas pela FK de progresso) ------------
INSERT INTO public.academy_lesson_versions (lesson_id, version, snapshot, created_by)
SELECT l.id, 1, to_jsonb(l), r.user_id
FROM public.academy_lessons l
CROSS JOIN (SELECT id AS user_id FROM public.user_roles WHERE role = 'admin' LIMIT 1) r
WHERE l.course_id = '11111111-1111-4111-8111-111111111111'
  AND NOT EXISTS (
    SELECT 1 FROM public.academy_lesson_versions v WHERE v.lesson_id = l.id AND v.version = 1
  );

-- 6. Planejamento de 30 dias do Método RECOMEÇO ---------------------------
-- 30 dias: aula recomendada (ciclo entre as 24 aulas), reflexão e meta.
INSERT INTO public.essentra_journey_days
  (id, course_id, day_number, title, lesson_id, reflection_prompt, activity_text, goal_text, release_mode)
SELECT
  'c' || lpad(d.day::text, 2, '0') || '-0000-4000-8000-000000000000',
  '11111111-1111-4111-8111-111111111111',
  d.day,
  'Dia ' || d.day || ' — RECOMEÇO',
  (
    SELECT l2.id FROM public.academy_lessons l2
    WHERE l2.course_id = '11111111-1111-4111-8111-111111111111'
    ORDER BY l2.position, l2.id
    OFFSET ((d.day - 1) % 24) LIMIT 1
  ),
  'O que este dia te mostrou sobre a forma como você tem se tratado?',
  'Reserve 15 minutos para o exercício da aula de hoje e registre no Diário Emocional.',
  'Assistir à aula do dia e escrever uma reflexão no diário.',
  'immediate'
FROM generate_series(1, 30) AS d(day)
ON CONFLICT (course_id, day_number) DO NOTHING;

-- 7. Configurações da EVA (persona complementar) --------------------------
INSERT INTO public.essentra_ai_settings (key, value)
VALUES (
  'persona',
  '{"instructions": "Ao sugerir exercícios, prefira os do módulo atual da aluna. Use o nome da aluna quando souber. Reforce: cada passo conta; progresso não é perfeição."}'::jsonb
)
ON CONFLICT (key) DO NOTHING;

-- 8. Base de conhecimento inicial da EVA ----------------------------------
INSERT INTO public.essentra_ai_knowledge_base (title, content, tags, source_type)
VALUES
  ('Método RECOMEÇO', 'O Método RECOMEÇO é a estrutura do curso O Fim do Abandono de Si: seis módulos que vão do reconhecimento dos padrões (deixar de ser prioridade, rejeição, dependência emocional) à reconstrução (posicionamento, vida sentimental e nova relação consigo mesma). Cada módulo tem aulas curtas, exercícios práticos e um diário guiado. A jornada recomendada é de 30 dias, um passo por dia.', ARRAY['recomeço','método','curso','módulos'], 'manual'),
  ('Diário Emocional', 'O Diário Emocional é um espaço privado da aluna para registrar o que sente, pensa e aprende durante a reconstrução. Nada do que está no diário é compartilhado na comunidade ou com outras pessoas. A EVA pode ajudar a sugerir reflexões, mas só acessa o diário com consentimento explícito.', ARRAY['diário','privacidade','reflexão'], 'manual'),
  ('Aulas ao vivo', 'As aulas ao vivo acontecem com o mentor Murilo Uckerman. As próximas transmissões aparecem na página Aulas ao Vivo e no painel principal, com botão de lembrete e opção de adicionar ao calendário. Transmissões encerradas ficam no histórico com acesso ao conteúdo.', ARRAY['aulas ao vivo','transmissão','calendário'], 'manual'),
  ('Certificado', 'O certificado é emitido automaticamente quando a aluna conclui todas as aulas do curso. Ele traz o nome da aluna, o curso, a carga horária e um código único de validação. O download é feito em PDF na página Certificados.', ARRAY['certificado','conclusão','validação'], 'manual')
ON CONFLICT DO NOTHING;

-- 9. Comunidade: categoria oficial fixada ---------------------------------
-- (a primeira publicação oficial é criada pelo admin pela interface)
-- Nada a fazer aqui; estrutura já existe na migration.

SELECT 'ESSENTRA seed aplicado: curso, 6 módulos, 24 aulas, 30 dias de jornada, EVA configurada.' AS resultado;