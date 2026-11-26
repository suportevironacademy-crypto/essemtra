# F4 — Automações e verificação integral Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Automatizar criação de rascunhos e análise configurável, com recuperação, notificações reais e verificação das quatro jornadas da plataforma.

**Architecture:** Publicação, encerramento e envio criam eventos transacionais de domínio, sem chamar o modelo dentro da transação. O dispatcher usa os jobs duráveis de F1 e handlers educacionais de F2; o suporte de F3 compartilha políticas, atividade e custos. Os efeitos de negócio são deduplicados mesmo quando o provedor recebe chamadas repetidas.

**Tech Stack:** Postgres/RLS/outbox, Supabase, Vercel Workflow, TanStack Start/React, AI SDK 7, Vitest/Testing Library, pgTAP e navegador conectado.

**Spec:** [Especificação aprovada](../specs/2026-10-20-platform-ai-design.md), seções 11–18. Depende de [F1](2026-10-20-ai-foundation.md), [F2](2026-10-20-ai-assessments.md) e [F3](2026-10-20-ai-support-search.md).

## Global Constraints

- A tarefa salva somente um rascunho e sinaliza a revisão pendente ao professor.
- Repetir o evento não cria outra atividade.
- Desativar a IA ou a ferramenta impede novas solicitações e cancela tarefas ainda não iniciadas.
- Antes de gravar qualquer mutação, o backend revalida a autorização e a configuração atual.
- Até três tentativas totais para falhas transitórias; chamadas realmente repetidas são contabilizadas.
- Uma prova, matrícula ou nota existente não é apagada para interromper a IA.
- Alterações são aditivas, preservam histórico publicado e precisam passar por testes de domínio, RLS, integração, tipagem, build e jornadas de navegador.

## Review Focus

1. Publicação repetida da mesma versão ou reentrega de evento: F4.1 confirma um rascunho por evento/aula/versão.
2. Queda depois do commit do evento e antes do start do workflow: F4.2 recupera a operação pendente sem resultado duplicado.
3. Revogação de professor/flag durante chamada já enviada: F4.2 registra consumo, mas bloqueia o efeito proibido.
4. Componente desmontado e retorno posterior à aula: F4.3 recupera estado e notificação persistidos.
5. Falta de Vault, executor, provedor ou autorização Supabase em implantação: F4.4 exige erro real identificado e impede ativação enganosa.

## File Structure e contratos

| Arquivos | Responsabilidade |
| --- | --- |
| `src/lib/academy/events.server.ts`, `src/lib/ai/automation.server.ts` | Eventos de domínio e despacho configurável |
| `src/workflows/ai-events.ts`, `src/lib/ai/jobs.server.ts` | Recuperação, concessão e retomada |
| `src/lib/ai/notifications.server.ts`, `src/components/vyron/ai/AiActivityCenter.tsx` | Notificação e acompanhamento persistidos |
| `src/test/ai-automation.test.ts`, `ai-recovery.test.ts`, `ai-notifications.test.tsx` | Duplicação, falhas e interface |
| `docs/testing/platform-ai.md` | Evidências, preparação de ambiente e roteiro de regressão |

### F4.1 — Eventos transacionais de aulas e entregas

**Files:** criar `src/lib/academy/events.server.ts`, `src/lib/ai/automation.server.ts`, `src/workflows/ai-events.ts`, `src/test/ai-automation.test.ts`, `supabase/tests/database/ai_automation.test.sql`; modificar serviços de conteúdo/avaliação e tipos gerados. Migração: `ai_automation_outbox`.

**Interfaces:** produzir `publishLesson(ctx, input: { lessonId: string; expectedVersion: number }): Promise<LessonDetails>`, `endLiveLesson(ctx, input: { lessonId: string; expectedVersion: number }): Promise<LessonDetails>`, `dispatchAiEvent(eventId: string): Promise<{ jobId: string | null }>`. `DomainEvent` possui ID, tipo `lesson_published | live_lesson_ended | attempt_submitted`, ator derivado da operação autenticada, contexto, versão e referência de entidade; não contém credenciais ou respostas privadas em payload público.

- [ ] Testar evento repetido, flags ligadas/desligadas, aula sem corpo e professor não atribuído. Asserções: `expect(draftsFor(eventId)).toHaveLength(1)` após duas entregas; nenhum rascunho é publicado; encerramento grava instante real e libera apenas a turma correta.
- [ ] Rodar `npm test -- src/test/ai-automation.test.ts` e confirmar falha. Criar outbox com chave única por tipo/entidade/versão e registrar o evento na mesma transação da publicação, encerramento ou entrega. Centralizar as transições em RPC/trigger protegido para que uma escrita autorizada pela API direta não contorne o evento ou a versão imutável. A transação não aguarda o modelo; o start é confirmado separadamente.
- [ ] Implementar dispatcher que consulta as flags atuais, usa `enqueueAiJob` e registra a referência do job. `attempt_submitted` só agenda análise discursiva quando configurada/necessária; a correção objetiva continua determinística e nunca libera nota automaticamente. Conteúdo insuficiente fica visível ao professor como solicitação que exige complemento.
- [ ] Passar testes e SQL; repetir publicação/encerramento após reload e conferir o mesmo rascunho. Commit: `feat: trigger reviewable AI drafts from academy events`.

### F4.2 — Recuperação, interrupção e contabilização sob falha

**Files:** ampliar `src/lib/ai/jobs.server.ts`, `automation.server.ts`, `src/workflows/ai-jobs.ts`, `ai-events.ts`, `src/lib/ai/usage.server.ts`; criar `src/test/ai-recovery.test.ts`, `supabase/tests/database/ai_recovery.test.sql`.

**Interfaces:** produzir `reconcileAiJob(ctx, jobId: string): Promise<AiJob>`, `recoverPendingAiEvents(ctx, input: { courseId?: string; limit: number }): Promise<{ resumed: string[] }>`. Recuperação pública exige propriedade/responsabilidade; a etapa interna do workflow resolve ator e evento do registro autenticado, nunca de parâmetros do modelo.

- [ ] Testar start sem confirmação, concessão expirada, duas execuções, falhas 429/5xx, saída inválida, revogação de matrícula/professor e desligamento da ferramenta durante a chamada. Asserções: até três tentativas totais; falha permanente não repete; uso efetivo permanece registrado; resultado proibido não é confirmado; não há segunda prova/análise/nota para a mesma operação.
- [ ] Rodar `npm test -- src/test/ai-recovery.test.ts` e confirmar falha. Recuperar tarefas/eventos persistidos sem runId por retomada explícita ou ao abrir o centro de atividade; manter um estado recuperável caso o processo termine antes do primeiro start confirmado. Um start confirmado garante execução durável independente do navegador.
- [ ] Implementar lock/concessão por job, reutilização de resultado já confirmado e política de reenvio sem cobrança fictícia de zero. Após esgotar tentativas, exigir nova solicitação identificada e sujeita às cotas, em vez de reiniciar silenciosamente o contador. Revalidar configuração/permissões antes de confirmar efeitos e liberar reservas não utilizadas.
- [ ] Passar testes, SQL de concorrência e uma simulação de interrupção do servidor durante trabalho local; confirmar retomada com resultado único. Commit: `fix: recover AI work safely across retries and access changes`.

### F4.3 — Atividade e notificações reais no fluxo do produto

**Files:** criar `src/lib/ai/notifications.server.ts`, `src/components/vyron/ai/AiActivityCenter.tsx`, `src/test/ai-notifications.test.tsx`, `supabase/tests/database/ai_notifications.test.sql`; modificar `AppShell.tsx`, `AiJobStatus.tsx`, `AiAdminPage.tsx`, `LessonEditor.tsx`, `AssessmentWorkspace.tsx`, `aula.$id.tsx`, `professor.salas.tsx`, `sala.$id.tsx` e tipos gerados. Migração: `ai_notifications`.

**Interfaces:** produzir `listAiActivity(ctx, input: { cursor?: string; limit: number }): Promise<ActivityPage>`, `markAiNotificationRead(ctx, notificationId: string): Promise<void>`; `AiActivityCenter` consome esse contrato e o acompanhamento/recuperação de jobs. Notificação é única por job/destinatário/tipo e possui `readAt` persistido.

- [ ] Testar desmontar componente, recarregar, completar job, falhar e reprocessar callback. Asserções: uma notificação por resultado; usuário B não lê notificação A; botão abre o rascunho salvo; contador do cabeçalho é agregado de dados reais, não um número de exemplo.
- [ ] Confirmar falha com `npm test -- src/test/ai-notifications.test.tsx`. Implementar “Gerando prova…”, progresso, revisão pendente, falha recuperável e resultado persistido, com estados acessíveis e sem bloquear navegação. Integrar publicar/encerrar aula, acesso ao exercício e atalhos para ajuda/revisão.
- [ ] Passar testes, SQL, tipagem e testar navegação em 390px/1440px. Conferir que desabilitar automação mantém geração manual autorizada e operações manuais de avaliação funcionando.
- [ ] Commit: `feat: surface real AI activity and review notifications`.

### F4.4 — Verificação integral e preparação de entrega

**Files:** criar `docs/testing/platform-ai.md`, `src/test/platform-ai-integration.test.ts`; ampliar testes de rotas, regressões que falharem e documentação de configuração. Mudanças de produto só entram aqui quando corrigem uma falha reproduzida pela verificação.

**Interfaces:** consumir os quatro planos e os 18 critérios de aceite da especificação; produzir relatório com comando, resultado, ambiente, evidência e limitações efetivamente observadas. Não adicionar endpoints de diagnóstico públicos ou atalhos que concedam papel administrativo ao navegador.

- [ ] Adicionar cenários de integração com provedor controlado: administrador configura → professor cadastra aula/turma/aluno → gera/revisa/publica → aluno conclui/responde/envia → IA sugere → professor libera → aluno recebe resultado/recomendação; suporte consulta contexto e cria chamado. Conferir API direta com conta sem vínculo, gabarito, plano desconhecido e mensagem maliciosa em material.
- [ ] Rodar `npm test`, `npx tsc --noEmit`, `npm run lint`, `npm run build`, `npx --yes supabase test db` e a integração contra banco local. O relatório distingue falhas já existentes de regressões; não declarar aprovação com comandos parciais ou testes ignorados.
- [ ] Verificar pelo navegador as quatro jornadas, inclusive renovação de sessão, erro de provedor, prazo com página fechada, atividade após navegação, reanálise de nota liberada, matrícula revogada e chamado repetido. Usar dados de teste próprios e registrar evidências das telas; não alterar registros reais de alunos para testar.
- [ ] Validar o alvo Vercel com `vercel project inspect --non-interactive`, o projeto Supabase `rhenllhnssimxqgibgku`, Vault/Storage/RLS, variáveis de backend por nome e funcionamento do executor. O conector Supabase recusou acesso na exploração: resolver a autenticação apropriada antes de qualquer migração remota. Não criar um banco substituto nem imprimir segredos para contornar isso.
- [ ] Preparar migrações verificadas e relatório de rollback: desligar a IA preserva provas, notas e políticas de proteção. Publicação segue a autorização da sessão; não fazer force push, rebase, amend ou squash de histórico já publicado. Commit: `test: verify integrated platform AI journeys`.

## Cobertura dos requisitos originais e conclusão

| Item | Tarefas responsáveis |
| --- | --- |
| 1. Área administrativa | F1.7 |
| 2. Configuração global | F1.4–F1.7 |
| 3. Comportamento | F1.4, F1.7, F3.3 |
| 4. IA educacional | F1.1–F1.2, F1.8, F2.2, F3.1 |
| 5. Exercícios | F2.1–F2.2, F2.5 |
| 6. Provas e revisão | F2.1–F2.2, F2.5 |
| 7. Prova para o aluno | F2.3, F2.6 |
| 8. Correção | F2.4 |
| 9. Aprovação de nota | F2.4–F2.5 |
| 10. Resultado | F2.4, F2.6 |
| 11. Aulas gravadas | F1.8, F2.6, F4.1 |
| 12. Aulas ao vivo | F4.1, F4.3 |
| 13. Busca semântica | F3.2, F3.6 |
| 14. Recomendações | F3.3, F3.6 |
| 15. Chat de suporte | F3.4, F3.6 |
| 16. Contexto real | F1.2, F3.3 |
| 17. Atendimento humano | F3.5–F3.6 |
| 18. Permissões | F1.1, F1.4, F3.3, F4.2 |
| 19. Logs | F1.5, F4.3 |
| 20. Consumo e custos | F1.5, F4.2 |
| 21. Segurança | F1.1, F1.3–F1.6, F2.3–F2.4, F3.2–F3.5 |
| 22. Serviço central | F1.4–F1.6, F2.2, F3.3–F3.4 |
| 23. Geração automática | F4.1 |
| 24. Assincronismo | F1.6, F4.2–F4.3 |
| 25. Professor | F1.8, F2.5, F3.6 |
| 26. Aluno | F2.6, F3.6, F4.3 |
| 27. Dados reais e fontes | F1.2, F1.8, F2.2, F3.1–F3.4 |
| 28. Jornadas completas | F4.4 |

Conclusão exige os quatro planos verificados e as quatro jornadas completas. A preparação destes documentos não representa execução das tarefas ou validação funcional da IA.
