# F1 — Fundação e administração de IA Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Disponibilizar conteúdo e vínculos reais, autorização, configuração segura, limites e um executor durável de IA administrável.

**Architecture:** Manter TanStack Start e Supabase, com operações de domínio autenticadas e RLS. Separar DTOs públicos dos dados privilegiados; usar Vault para credenciais e Vercel Workflow para tarefas. Esta entrega deve funcionar independentemente das funcionalidades educacionais adicionadas em F2.

**Tech Stack:** Node.js 24.x, React 19, TypeScript estrito, AI SDK 7, Supabase JS 2.118.0, Postgres/pgTAP, Vitest, Vercel Workflow 5.

**Spec:** [Especificação aprovada](../specs/2026-10-20-platform-ai-design.md), seções 1–7 e 12–17.

## Global Constraints

- A IA não publica avaliações nem libera notas por conta própria.
- Toda leitura ou mutação passa por autenticação, autorização e funções de domínio do backend.
- Gabaritos, credenciais e notas ainda não liberadas não chegam ao navegador do aluno nem ao contexto do assistente do aluno.
- Chaves completas não aparecem em consultas administrativas, logs, exportações ou histórico de mensagens.
- A configuração começa desativada até existir uma conexão válida.
- RLS e grants mínimos em todas as tabelas expostas; atribuição explícita por UUID, sem inferir identidade por nome ou idioma.
- Trabalho em `C:/Users/Micro/Desktop/vyron-academy`, branch `feat/platform-ai`; preservar alterações existentes e histórico Lovable.
- Preservar o prazo de 86400 segundos de `minimumReleaseAge` em `bunfig.toml`; dependências adicionadas com versão exata e lockfile atualizado.

## Review Focus

1. Falha na consulta de função não pode liberar uma página administrativa: teste de F1.1.
2. Identificador legado `joao` não pode se transformar na conta de um aluno por aproximação de nome: teste de F1.3.
3. Alterar o modelo/credencial invalida a conexão anteriormente testada: teste de F1.4.
4. Virada do dia em America/Sao_Paulo e chamadas concorrentes não podem duplicar saldo de cota: teste de F1.5.
5. Reinício entre criação da tarefa e confirmação do executor precisa permitir retomada sem dois resultados: teste de F1.6.

## Ordem e contratos compartilhados

Executar F1 antes de [F2](2026-10-20-ai-assessments.md) e [F3](2026-10-20-ai-support-search.md). [F4](2026-10-20-ai-automations.md) depende das três entregas. Os quatro planos fazem parte da mesma revisão.

`src/lib/ai/contracts.ts`, criado em F1.1, será a fonte dos seguintes contratos:

```ts
type Role = 'aluno' | 'professor' | 'admin';
type Actor = { userId: string; roles: Role[] };
type AiScope = { courseId?: string; classId?: string; lessonIds: string[] };
type AiToolName = 'search_lessons' | 'search_materials' | 'generate_exercise' | 'generate_exam'
  | 'analyze_attempt' | 'analyze_answers' | 'recommend_content' | 'read_student_context'
  | 'read_progress' | 'read_grades' | 'read_plan' | 'support_chat' | 'create_ticket' | 'create_review';
type AiOperation = AiToolName | 'test_connection' | 'extract_material' | 'index_content';
type AiJobStatus = 'queued' | 'running' | 'retrying' | 'succeeded' | 'failed' | 'cancelled';
type AiErrorCode = 'UNAUTHORIZED' | 'FORBIDDEN' | 'AI_DISABLED' | 'TOOL_DISABLED'
  | 'INSUFFICIENT_CONTENT' | 'MODEL_UNSUPPORTED' | 'LIMIT_REACHED' | 'PROVIDER_UNAVAILABLE'
  | 'INVALID_INPUT' | 'INVALID_OUTPUT' | 'CONFLICT' | 'NOT_FOUND' | 'WORKER_UNAVAILABLE'
  | 'CONTENT_NOT_READY' | 'INDEX_NOT_READY' | 'ATTEMPT_EXPIRED';
type ApiResult<T> = { ok: true; data: T } | { ok: false; code: AiErrorCode; message: string };
type AiRequest = { operation: AiOperation; scope: AiScope; payload: unknown; idempotencyKey: string };
type AiJob = { id: string; actorId: string; operation: AiOperation; scope: AiScope;
  status: AiJobStatus; configVersion: number; progress: number; attemptCount: number;
  resultRef: string | null; runId: string | null; errorCode: AiErrorCode | null;
  createdAt: string; finishedAt: string | null };
```

`AiPolicyContext` contém `actor: Actor`, `supabase: SupabaseClient<Database>` e `execution: { mode: 'session' } | { mode: 'worker'; jobId: string }`. Na sessão, a identidade vem do middleware. No worker, vem da tarefa já autenticada e das funções/vínculos atuais consultados no banco; o cliente privilegiado não é tratado como se RLS de usuário ainda estivesse aplicada. A política revalida o ator antes das leituras e dos efeitos. Funções de domínio lançam erro com `code`; server functions convertem para `ApiResult<T>`. `payload` só é aceito depois de passar no schema registrado para a operação; não é uma entrada livre para o modelo ou banco.

Operações internas não se tornam ferramentas do modelo: `test_connection` é diagnóstico administrativo, `extract_material` é processamento de conteúdo e `index_content` é indexação autorizada. Desativar IA bloqueia chamadas de modelo, não conclusão de aula, prazo de tentativa, extração textual ou atendimento humano confirmado. As flags específicas continuam sendo verificadas nas funções que as exigem.

As migrações citadas abaixo são criadas com `npx --yes supabase migration new NOME`; usar o caminho efetivamente impresso pelo CLI, sem inventar timestamps. Iterar SQL somente no banco local, validar e preencher a migração com o SQL final. Nunca experimentar o schema em produção. Atualizar `src/integrations/supabase/types.ts` pelo gerador após cada conjunto de migrações.

## File Structure

| Arquivos | Responsabilidade |
| --- | --- |
| `src/lib/ai/contracts.ts`, `errors.ts`, `policy.server.ts` | Tipos, erros e autorização |
| `src/lib/academy/contracts.ts`, `catalog.server.ts`, `catalog.functions.ts` | Cadastro e leitura de conteúdo/vínculos |
| `src/lib/assessments/public-view.ts`, `legacy.server.ts` | Projeção segura e compatibilidade |
| `src/lib/ai/config.server.ts`, `providers.server.ts`, `usage.server.ts`, `jobs.server.ts` | Serviço central e infraestrutura |
| `src/lib/ai.functions.ts`, `src/workflows/ai-jobs.ts`, `src/hooks/useAiJob.ts` | Fronteira autenticada e acompanhamento |
| `src/components/vyron/ai/*`, `src/components/vyron/academy/*` | Telas integradas ao AppShell |
| `src/test/ai-*.test.ts`, `src/test/academy-*.test.tsx`, `supabase/tests/database/ai_*.test.sql` | Regressão de domínio, UI e RLS |

### F1.1 — Identidade, autorização e dados fundamentais

**Files:** criar `src/lib/ai/contracts.ts`, `errors.ts`, `policy.server.ts`, `src/lib/academy/contracts.ts`, `scripts/ai-db-local.mjs`, `src/test/fixtures/ai-foundation.ts`, `src/test/ai-policy.test.ts`, `supabase/tests/database/ai_foundation.test.sql`; modificar `package.json`, `bun.lock`, `vitest.config.ts`, `src/routes/_authenticated/route.tsx`, tipos gerados. Migração: `ai_academy_foundation`.

**Interfaces:** produzir `actorFromContext(context): Promise<Actor>`, `assertDomainAccess(ctx: AiPolicyContext, scope: AiScope, access: 'read' | 'teach' | 'admin'): Promise<void>` e `authorizeAiAction(ctx: AiPolicyContext, operation: AiOperation, scope: AiScope): Promise<void>`. O último incorpora a configuração de F1.4 quando ela estiver disponível. Os tipos de catálogo são schemas Zod com campos listados na seção 4 da especificação.

- [ ] Preparar o baseline: `npm exec --yes --package=bun -- bun install --frozen-lockfile`, `npm test`, `npx tsc --noEmit`, `npm run build`. Registrar falhas pré-existentes. Separar Vitest em projetos `ui` para `.test.tsx/.spec.tsx` com jsdom e o setup existente, e `server` para `.test.ts/.spec.ts` com Node e sem setup DOM; manter `npm test` executando ambos e os filtros de caminho abaixo funcionando. Conferir Docker e `npx --yes supabase --help` antes de iniciar o banco local; não alterar o projeto remoto.
- [ ] Criar testes para aluno A/B, professor atribuído/não atribuído e administrador. Asserções centrais: `expect(await visibleLessons(studentA)).not.toContainEqual(expect.objectContaining({ courseId: 'course-b' }))`; `await expect(assertDomainAccess(unassignedTeacher, scope, 'teach')).rejects.toMatchObject({ code: 'FORBIDDEN' })`; uma falha de `getAccount` deve redirecionar/mostrar erro, nunca liberar `/admin`.
- [ ] Executar `npm test -- src/test/ai-policy.test.ts` e confirmar falha funcional. Criar `academy_courses`, `academy_modules`, `academy_lessons`, `academy_lesson_versions`, `academy_materials`, `academy_classes`, `academy_teaching_assignments`, `academy_enrollments`, `academy_plans`, `academy_lesson_progress`, com UUIDs, FKs, índices dos vínculos e RLS. Progresso é único por conta/aula/versão; matrículas usam UUID autenticado. Aplicar grants mínimos.
- [ ] Implementar as funções e o bloqueio fechado de rotas. O helper SQL local usa `pg`, adicionado como dev dependency exata, e exige `VYRON_TEST_DATABASE_URL` apontando para loopback antes de aplicar SQL; não imprime conexão ou credenciais. As fixtures só criam dados no banco local identificado.
- [ ] Verificar `npm test -- src/test/ai-policy.test.ts`, `npx --yes supabase test db`, `npx tsc --noEmit`; confirmar também consulta REST direta com alunos A/B. Commit: `feat: add academy identity and scoped access foundation`.

### F1.2 — Serviços de conteúdo, matrícula, plano e progresso

**Files:** criar `src/lib/academy/catalog.server.ts`, `catalog.functions.ts`, `src/test/academy-catalog.test.ts`, `supabase/tests/database/ai_catalog.test.sql`; modificar tipos gerados.

**Interfaces:** consumir `AiPolicyContext` e os schemas de F1.1. Produzir `getCatalog(ctx, query: { courseId?: string; cursor?: string; limit: number }): Promise<CatalogPage>`, `getLesson(ctx, lessonId: string): Promise<LessonDetails>`, `saveCatalogEntity(ctx, command: CatalogCommand): Promise<CatalogRecord>`, `completeLesson(ctx, lessonId: string, version: number): Promise<LessonProgress>`, `getAcademyPeople(ctx, role: 'aluno' | 'professor'): Promise<AcademyPerson[]>`, `setTeacherRole(ctx, input: { userId: string; enabled: boolean }): Promise<void>`. As duas últimas são administrativas, verificam o papel protegido no backend e não permitem conceder papel de administrador. `CatalogCommand` é união discriminada para curso, módulo, aula, material, turma, atribuição, matrícula e plano; não admite identidade de execução fornecida pelo cliente.

Fixar em `academy/contracts.ts` os nomes consumidos pelas outras entregas: `CourseRecord` tem id/slug/title/language/level/status; `CourseModule` tem id/courseId/title/position; `LessonDetails` tem id/courseId/moduleId/classId/teacherUserId/kind/title/body/transcript/videoUrl/version/status/startsAt/endedAt/roomId; `Enrollment` tem id/studentUserId/courseId/classId/planId/status/startsAt/endsAt; `MaterialRecord` tem id/lessonId/lessonVersion/storagePath/mimeType/sizeBytes/contentHash/extractionStatus; `LessonProgress` tem userId/lessonId/version/startedAt/completedAt. IDs opcionais e datas ausentes são `null` nos DTOs. Contas retornadas em `AcademyPerson` têm somente userId/displayName/roles; nenhuma consulta lista segredos de Auth.

- [ ] Criar testes com aula oficial, aluno matriculado, matrícula suspensa e plano sem preço informado. Asserções: concluir duas vezes preserva uma conclusão; conta B recebe `FORBIDDEN`; `plan.priceCents === null` continua desconhecido, não vira zero; material privado exige vínculo; aluno/professor não altera `user_roles` e o administrador só concede/revoga papel de professor pela operação específica auditada.
- [ ] Executar `npm test -- src/test/academy-catalog.test.ts` e confirmar falhas. Implementar CRUD validado, paginação de 1–100 registros, ordem de módulos/aulas, datas ISO reais, referências de mídia e gravação de texto/transcrição. Usar versão esperada para rejeitar atualização concorrente com `CONFLICT`.
- [ ] Expor server functions autenticadas em `catalog.functions.ts`, retornando `ApiResult<T>`. Atualizar progresso a partir das conclusões e matrícula; não copiar percentuais de `data.ts`. O cadastro de material grava metadados do upload privado; extração pertence a F3.1.
- [ ] Rodar o teste e os testes SQL; confirmar persistência após nova sessão e tentativa de alteração por professor não atribuído. Commit: `feat: persist scoped academy content and progress`.

### F1.3 — Proteger o gabarito legado e tornar a nota autoritativa no servidor

**Files:** criar `src/lib/assessments/public-view.ts`, `legacy.server.ts`, `src/test/assessment-privacy.test.ts`, `supabase/tests/database/ai_assessment_privacy.test.sql`; modificar `src/lib/platform.functions.ts`, `src/components/vyron/store.ts`, `assessment-model.ts`, `StudentAssessments.tsx`. Migração: `ai_assessment_privacy`.

**Interfaces:** produzir `PublicQuestion = { id: string; q: string; options: string[]; points: number; kind: 'multiple_choice' | 'true_false' | 'short_answer' | 'essay' }`, `PublicAssessment` com metadados/regras e apenas essas questões, `toPublicAssessment(legacy: AiAssessment, versionId: string): PublicAssessment`, `getStudentAssessments(ctx): Promise<PublicAssessment[]>`. O retorno de `saveAttemptFn` passa a incluir o DTO de tentativa confirmado pelo servidor.

- [ ] Criar regressão que busca a prova publicada pela função e pela Data API direta: `expect(JSON.stringify(publicDoc)).not.toContain('private-answer-sentinel')`; a conta não matriculada vê zero registros; um legado `studentIds: ['joao']` não concede acesso a outro UUID.
- [ ] Executar `npm test -- src/test/assessment-privacy.test.ts` e confirmar falha. Restringir `assessments` completo a professor responsável/admin; criar `assessment_student_versions` e `assessment_recipients` com projeção por whitelist e RLS de destinatário/matrícula. Guardar referências do legado para revisão administrativa sem remover o original.
- [ ] Alterar `getPlatform` para DTOs por função, sem chave de respostas ao aluno. Separar a coleção de editor do professor da coleção pública e remover as avaliações de exemplo de `StudentAssessments.tsx`. Restringir também a leitura legada de `students` por professor aos vínculos efetivos; cadastros sem conta associada ficam somente na regularização administrativa, sem compor métricas de alunos matriculados. `totalPoints` e apresentação aceitam a forma pública; retirar cálculo de nota do `store.finishAttempt`, aguardar o resultado do servidor e manter erro recuperável quando a gravação falhar. Preservar resultados legados já liberados.
- [ ] Verificar testes novos, testes legados de avaliação e SQL/RLS; garantir que não existe um segundo caminho REST para ler o documento secreto. Commit: `fix: protect published answer keys and trust server grading`.

### F1.4 — Configuração segura, provedores e teste de conexão

**Files:** criar `src/lib/ai/config.server.ts`, `providers.server.ts`, `src/test/ai-config.test.ts`, `ai-providers.test.ts`, `supabase/tests/database/ai_config.test.sql`; ampliar `contracts.ts`; modificar `package.json`, `bun.lock`. Migração: `ai_configuration`.

**Interfaces:** produzir `getAiConfig(ctx): Promise<PublicAiConfig>`, `saveAiConfig(ctx, input: { expectedVersion: number; patch: AiConfigPatch }): Promise<PublicAiConfig>`, `replaceProviderSecret(ctx, input: { provider: ProviderId; secret: string }): Promise<{ configured: boolean }>`, `removeProviderSecret(ctx, provider: ProviderId): Promise<{ configured: false }>`, `testProviderConnection(ctx, input: { configVersion: number }): Promise<ConnectionResult>`, `loadInternalAiConfig(version?: number): Promise<InternalAiConfig>`, `getGenerationModel(configVersion: number): Promise<LanguageModel>`, `getEmbeddingModel(configVersion: number): Promise<EmbeddingModel>`. `ProviderId` é `lovable | vercel | openai`; o DTO público contém apenas `secretConfigured`, jamais a referência interna ou a chave.

`PublicAiConfig`, definido em `contracts.ts`, tem `version`, `enabled`, `generation`, `embeddings`, `limits`, `behavior`, `permissions`, `automations`, `autonomy`, `temperature` e `connection`. `generation/embeddings` identificam provedor/modelo e configuração de segredo; embeddings também inclui dimensão. Os grupos seguem exatamente os campos da seção 5 da especificação; `connection` tem status `untested/ok/error`, testedAt e configVersion. `AiConfigPatch` é o schema de edição desses grupos, sem estado de teste ou referência de segredo. `InternalAiConfig`, somente em `config.server.ts`, acrescenta referências Vault. Persistir defaults desativados; ativar exige limites positivos, configuração compatível e teste da versão atual.

- [ ] Criar testes de persistência, acesso administrativo, chave-sentinela, saída pública sem segredo, alteração concorrente e reset do teste ao mudar modelo/credencial. Asserções: `expect(publicConfig.enabled).toBe(false)` inicialmente; `expect(JSON.stringify(publicConfig)).not.toContain(secret)`; modelo alterado deixa `connection.status === 'untested'`; remover credencial deixa o provedor sem configuração e não reativa silenciosamente uma chave de ambiente.
- [ ] Confirmar falha com `npm test -- src/test/ai-config.test.ts src/test/ai-providers.test.ts`. Criar `ai_configurations` versionada, referências de credencial e wrappers Vault limitados a `service_role`, com grants revogados dos papéis públicos na mesma transação.
- [ ] Implementar adaptadores por provedor, verificando documentação instalada de AI SDK 7. Adicionar `@ai-sdk/gateway` com versão exata compatível usando Bun e o prazo mínimo já configurado; não atualizar as dependências atuais sem necessidade. Validar modelo no catálogo/teste do provedor; omitir temperatura quando a capacidade não estiver comprovada. Instruções editáveis não substituem as invariantes. Um ambiente sem Vault não permite cadastrar chave em texto puro.
- [ ] Passar testes e pgTAP, incluindo `has_function_privilege` negado para `anon`/`authenticated` nas funções de segredo. Integrar uso/auditoria em F1.5 e o diagnóstico assíncrono em F1.6. Commit: `feat: add secure AI configuration and provider adapters`.

### F1.5 — Reservas atômicas, auditoria e métricas reais

**Files:** criar `src/lib/ai/usage.server.ts`, `src/test/ai-usage.test.ts`, `supabase/tests/database/ai_usage.test.sql`; ampliar `contracts.ts`. Migração: `ai_usage_control`.

**Interfaces:** produzir `reserveUsage(ctx, input: UsageRequest): Promise<UsageReservation>`, `settleUsage(reservationId: string, actual: ActualUsage): Promise<void>`, `releaseUnusedReservation(reservationId: string): Promise<void>`, `getAiMetrics(ctx, filter: UsageFilter): Promise<AiMetrics>` e `generateWithUsage<T>(ctx, input: StructuredCall<T>): Promise<T>`. `UsageRequest` inclui requestId, operação, modelo, curso opcional, estimativa de entrada, limite de saída e reserva monetária opcional; `ActualUsage` mantém tokens/custo desconhecidos como `null`. `StructuredCall<T>` tem requestId, operation, scope, configVersion, prompt e `schema: z.ZodType<T>`; chama o adaptador, valida o resultado e concilia uso sem devolver segredo. Reservas usam inteiros em micros da moeda configurada.

- [ ] Testar dez reservas concorrentes quando resta uma vaga: exatamente uma aprovada. Testar que `2026-10-21T02:59:59Z` e `2026-10-21T03:00:00Z` pertencem a dias distintos em America/Sao_Paulo; preço ausente com teto monetário ativo impede chamada; tokens ausentes não aparecem como zero.
- [ ] Confirmar falha com `npm test -- src/test/ai-usage.test.ts`. Criar `ai_usage_reservations`, `ai_usage_events`, `ai_audit_events`, `ai_model_prices` e RPCs transacionais de reserva/conciliação com locks e idempotência por requestId.
- [ ] Implementar limites globais/por conta, chamadas por minuto, concorrência, contexto e saída; `maxToolSteps` varia de 1 a 5. Configurar limites explícitos antes da ativação, preços versionados e erros sanitizados. O teste de conexão administrativo ignora apenas a chave global desligada, não limites nem auditoria.
- [ ] Verificar testes de concorrência no banco real, métricas filtradas e ausência de segredos nos erros. Commit: `feat: enforce atomic AI budgets and record actual usage`.

### F1.6 — Executor durável e acompanhamento de tarefas

**Files:** criar `src/lib/ai/jobs.server.ts`, `src/lib/ai.functions.ts`, `src/workflows/ai-jobs.ts`, `src/hooks/useAiJob.ts`, `src/test/ai-jobs.test.ts`, `supabase/tests/database/ai_jobs.test.sql`; modificar `vite.config.ts`, `tsconfig.json`, `package.json`, `bun.lock`, `.gitignore`, `assessment.functions.ts`. Migração: `ai_jobs`.

**Interfaces:** produzir `enqueueAiJob(ctx, request: AiRequest): Promise<AiJob>`, `getAiJob(ctx, id: string): Promise<AiJob>`, `retryAiJob(ctx, id: string): Promise<AiJob>`, `registerAiHandler(operation: AiOperation, handler: AiJobHandler): void`, `runAiJob(jobId: string): Promise<{ resultRef: string | null }>`. Definir `AuthorizedAiJob = { job: AiJob; ctx: AiPolicyContext; config: InternalAiConfig; payload: unknown }` em arquivo de backend e `AiJobHandler = (job: AuthorizedAiJob) => Promise<{ resultRef: string | null }>`. O contexto é confiável e o payload já passou no schema da operação; o uso é registrado pelos wrappers de F1.5. `useAiJob(id: string | null)` retorna estado, erro e função de atualização.

- [ ] Testar requisição repetida, start sem confirmação, retorno ao mesmo job após reload, dupla execução, chave global desativada e ator revogado. Asserções: pedidos iguais retornam o mesmo ID; apenas um resultado é confirmado; conta B não lê job da conta A; uma operação sem handler retorna `WORKER_UNAVAILABLE`.
- [ ] Confirmar falha com `npm test -- src/test/ai-jobs.test.ts`. Criar `ai_jobs` e `ai_job_payloads` restrito, unicidade de ator/operação/idempotencyKey e concessão recuperável de execução. Revalidar acesso antes da leitura e do commit de resultado; até três tentativas totais para falhas transitórias.
- [ ] Adicionar Workflow 5 exato compatível, ler suas referências instaladas e integrar `workflow/vite` antes das transformações, respeitando o wrapper Lovable sem plugins duplicados. Implementar `test_connection` como primeira operação real. Capturar falha de start como recuperável; reexecuções não criam outra prova nem reutilizam uma cota já consumida como se fosse grátis. Credenciais só são lidas dentro de etapas, sem retorná-las ao estado persistido.
- [ ] Fazer o gerador legado passar pelo serviço central ou retornar indisponibilidade explícita até F2 registrar geração; remover qualquer chamada paralela que contorne configuração/cotas. Preservar `.vercel` e `.env*` no ignore; arquivos de dados locais do workflow também ficam ignorados.
- [ ] Passar testes, `npx tsc --noEmit`, `npm run build` e verificar dev/preview Lovable e saída de build Vercel. Se a integração do plugin não suportar o wrapper, corrigir a integração antes de avançar; não trocar execução durável por uma promise descartável. Commit: `feat: run authorized AI jobs durably`.

### F1.7 — Central administrativa de configuração e consumo

**Files:** criar `src/routes/_authenticated/admin.ia.tsx`, `src/components/vyron/ai/AiAdminPage.tsx`, `AiConfigForm.tsx`, `AiActivityPanel.tsx`, `AiJobStatus.tsx`, `src/test/ai-admin.test.tsx`; modificar `AppShell.tsx`, `styles.css`, `ai.functions.ts` e a árvore de rotas pelo gerador.

**Interfaces:** consumir as operações de configuração, conexão, métricas e jobs. Produzir componentes `AiAdminPage(): ReactElement` e `AiJobStatus({ jobId }: { jobId: string | null }): ReactElement`; expor server functions administrativas com `ApiResult<PublicAiConfig | AiMetrics | AiJob>` conforme a operação.

- [ ] Criar testes de habilitar/desabilitar, validação de limites e campo de segredo que fica vazio após salvar; submissão com erro não produz toast de sucesso. O painel apresenta “não informado” para uso/custo desconhecido e “não testada” antes do teste de conexão.
- [ ] Confirmar falha com `npm test -- src/test/ai-admin.test.tsx`. Implementar as seis áreas da seção 5 da especificação, incluindo comportamento, autonomia, ferramentas e flags de automação. A ativação exige configuração válida e conexão testada na versão atual. Flags não implementadas nas entregas seguintes são exibidas como indisponíveis, sem simular execução.
- [ ] Integrar o menu **Configuração da IA** em desktop/celular; usar componentes existentes e consultas autenticadas, sem conteúdo demonstrativo. Estado de carregamento/erro e reenvio ficam explícitos.
- [ ] Passar testes/componentes, tipagem e conferir `/admin/ia` em 390px e 1440px, inclusive acesso negado de aluno. Commit: `feat: add the AI administration center`.

### F1.8 — Cadastros oficiais e páginas de curso/aula com dados reais

**Files:** criar `src/components/vyron/academy/CatalogAdmin.tsx`, `LessonEditor.tsx`, `EnrollmentManager.tsx`, `src/hooks/useAcademyCatalog.ts`, `src/test/academy-pages.test.tsx`; modificar `admin.cursos.tsx`, `admin.alunos.tsx`, `admin.professores.tsx`, `admin.planos.tsx`, `professor.cursos.tsx`, `professor.aulas.tsx`, `professor.materiais.tsx`, `cursos.index.tsx`, `cursos.$slug.tsx`, `aula.$id.tsx`, `progresso.tsx`, `src/components/vyron/data.ts`.

**Interfaces:** consumir `getCatalog`, `getLesson`, `saveCatalogEntity`, `completeLesson`. Produzir `useAcademyCatalog(query): { data: CatalogPage | null; loading: boolean; error: string | null; refresh(): void }`; formulários usam os schemas da operação correspondente.

- [ ] Testar cadastro de curso/módulo/aula com texto oficial, atribuição de professor, vínculo de aluno, plano e conclusão persistida. Aula sem vídeo não oferece reprodução falsa; matrícula suspensa não vê o corpo; atualização concorrente preserva a versão do outro editor e pede recarga.
- [ ] Confirmar falha com `npm test -- src/test/academy-pages.test.tsx`. Implementar os cadastros necessários e remover números/estados operacionais de exemplo das páginas modificadas. `data.ts` mantém somente ativos visuais e dados explicitamente estáticos; o catálogo de rascunhos não concede matrícula.
- [ ] Passar testes, testes SQL, tipagem e build. Verificar no navegador administrador → professor atribuído → aluno matriculado → conclusão → nova sessão; conferir professor não atribuído e aluno de outro curso. Fazer um teste de conexão real somente com provedor/limites configurados, verificando job e consumo registrado.
- [ ] Commit: `feat: connect academy pages to official persisted content`. Saída de F1: configuração real administrável, conteúdo/vínculos reais, gabarito protegido e tarefa durável verificável; registrar resultados no relatório de execução antes de iniciar F2/F3.
