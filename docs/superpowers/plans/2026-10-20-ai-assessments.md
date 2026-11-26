# F2 — Avaliações educacionais integradas Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Completar geração fundamentada, revisão, publicação, tentativa, análise e liberação de resultados por professor.

**Architecture:** Reutilizar o editor e o executor de F1 com versões imutáveis e gabarito separado. O servidor decide identidade, acesso, tempo, tentativas e pontuação; a IA só sugere questões e avaliação de rubricas. A nota liberada é uma revisão humana persistida.

**Tech Stack:** React 19, TanStack Start, TypeScript/Zod, AI SDK 7, Supabase/Postgres, Vercel Workflow, Vitest/Testing Library e pgTAP.

**Spec:** [Especificação aprovada](../specs/2026-10-20-platform-ai-design.md), seções 8–10, 12 e 17. Pré-requisito: [F1](2026-10-20-ai-foundation.md) verificado.

## Global Constraints

- A IA não publica avaliações nem libera notas por conta própria.
- Alterar uma prova publicada cria outra versão. As tentativas conservam as questões e os critérios vigentes quando foram iniciadas.
- Quantidade de 1 a 60 questões; nota final das provas normalizada de 0 a 10; arredondamento para uma casa decimal na apresentação.
- Objetivas são comparadas deterministicamente no servidor; respostas em branco recebem zero ponto.
- O aluno não recebe gabarito ou sugestão de nota antes da liberação autorizada; revisão também respeita tentativas restantes.
- Toda aula, fonte e destinatário passa pelas políticas de F1. Nenhum identificador enviado pelo cliente escolhe o ator.
- Cada teste abaixo passa por vermelho → implementação → verde; commits contêm apenas arquivos da tarefa e migrações geradas pelo CLI.

## Review Focus

1. Duas abas iniciando ou enviando a mesma tentativa: F2.3 testa unicidade/idempotência.
2. Autosave antigo chegando depois de uma resposta nova: F2.3 testa conflito de revisão; F2.6 testa a UX de salvamento.
3. Expiração com a página fechada ou relógio do cliente alterado: F2.3 usa prazo do servidor e workflow independente da IA.
4. Nova análise de nota já liberada: F2.4 mantém a revisão vigente até outra aprovação.
5. Regeneração de uma questão com prova original já usada: F2.2 e F2.5 verificam rascunho novo e preservação das demais questões.

## File Structure e contratos

| Arquivos | Responsabilidade |
| --- | --- |
| `src/lib/assessments/contracts.ts`, `model.ts`, `repository.server.ts` | Questões, versões, publicação e destinatários |
| `src/lib/ai/education.server.ts` | Geração e análise fundamentadas, registradas em F1 |
| `src/lib/assessments/attempts.server.ts`, `grading.server.ts` | Tentativa, correção, aprovação e resultado |
| `src/lib/assessments.functions.ts`, `src/workflows/attempt-deadline.ts` | Fronteira autenticada e encerramento por prazo |
| `AssessmentWorkspace.tsx`, `AssessmentPaper.tsx`, `StudentAssessments.tsx`, `store.ts` | Integração ao produto existente |

`contracts.ts`, criado em F2.1, define: `QuestionKind` com os quatro valores de F1; `QuestionDraft` estendendo `PublicQuestion` com `difficulty`, `topic`, `sourceIds` e `answerKey`; `AnswerKey` com resposta correta/aceitas, normalização de curta, rubrica e explicação; `AssessmentDraft` com curso/aulas/turma, regras e questões; `PublishedVersion` com ID imutável e questões públicas; `AttemptView` sem nota pendente, com `id`, `versionId`, `seq`, `responses: Record<string,string>`, `revision`, `startedAt`, `deadlineAt`, `finishedAt`, `status` e resultado liberado opcional; `ObjectiveGrade` com pontos por questão, respondidas/em branco e pontos ganhos/máximos; `GradeProposal` e `ReleasedResult` separados. Nota aprovada carrega `reviewerId`, `analysisVersion` e `releasedAt`.

Em `ReleasedResult`, fixar `score`, `maxScore`, `normalizedScore`, `earned`, `totalPoints`, `correct`, `incorrect`, `unanswered`, `feedback` e itens por questão. `score/maxScore` é a apresentação da atividade; `normalizedScore` sempre usa escala 0–10 para desempenho. Para provas, maxScore é 10; para exercício, usa o máximo positivo configurado. Os campos de revisor/versão/data acompanham toda liberação.

### F2.1 — Contratos, versões e publicação por destinatário

**Files:** criar `src/lib/assessments/contracts.ts`, `model.ts`, `repository.server.ts`, `src/lib/assessments.functions.ts`, `src/test/assessment-publication.test.ts`, `src/test/fixtures/ai-assessments.ts`, `supabase/tests/database/ai_assessments.test.sql`; ampliar os adaptadores de F1 e tipos gerados. Migração: `ai_assessments`.

**Interfaces:** produzir `assessmentDraftSchema`, `saveAssessmentDraft(ctx, draft: AssessmentDraft): Promise<AssessmentDraft>`, `publishAssessment(ctx, input: { draftId: string; expectedRevision: number; audience: Audience }): Promise<PublishedVersion>`, `getTeacherAssessment(ctx, id: string): Promise<AssessmentDraft>`, `getStudentAssessment(ctx, versionId: string): Promise<PublicAssessment>`. `Audience` referencia turma por UUID ou lista de UUIDs matriculados, com agenda, prazo opcional e regra de liberação.

- [ ] Escrever testes para questões sem fonte, pontuação não positiva, alternativas duplicadas, destinatário de outra turma e publicação concorrente. Asserções: `expect(assessmentDraftSchema.safeParse({ ...draft, questions: Array(61).fill(draft.questions[0]) }).success).toBe(false)`; alterar prova publicada produz outro ID de versão; aluno não vê `answerKey` em nenhuma projeção.
- [ ] Rodar `npm test -- src/test/assessment-publication.test.ts` e confirmar falha. Acrescentar versões privadas, `assessment_answer_keys` restrito, vínculos de fonte e estado `draft/in_review/published/archived`; estender `assessment_student_versions` de F1. A publicação é uma transação com snapshot e autorização, sem campo `published` arbitrário aceito do cliente.
- [ ] Implementar validação dos quatro tipos, regras da atividade, audiência e compatibilidade legada. Manter `q`, alternativas textuais únicas e IDs estáveis de questão; respostas aceitas de curta usam NFC, trim/espaço normalizado e configuração explícita de caixa, preservando acentos.
- [ ] Passar testes, SQL e tipagem. Commit: `feat: version assessments and authorize publication audiences`.

### F2.2 — Geração a partir de aulas e revisão de questões

**Files:** criar `src/lib/ai/education.server.ts`, `src/test/ai-education.test.ts`; ampliar schemas de F2.1, registro de jobs, `assessment.functions.ts` e adaptadores de provedores.

**Interfaces:** produzir `requestAssessmentGeneration(ctx, input: GenerationRequest): Promise<AiJob>`, `getGenerationSources(ctx, scope: AiScope): Promise<GenerationSource[]>` e handler `generateAssessmentDraft(job: AuthorizedAiJob): Promise<{ resultRef: string }>`. `GenerationRequest` inclui escopo, contagem, distribuição, dificuldade, regras e ação `generate | regenerate_question | append_questions | create_review`, com ID de rascunho/questão e expectedDraftRevision quando editar um rascunho existente. `GenerationSource`, definido em `academy/contracts.ts` nesta tarefa, tem id/lessonId/lessonVersion/materialId/page/text/contentHash; o ID deriva da versão da fonte e de seu hash. `AuthorizedAiJob` é o contexto validado pelo handler de F1.6, sem identidade vinda do modelo.

- [ ] Testar fonte real e título sem corpo: a primeira gera rascunho; o segundo retorna `INSUFFICIENT_CONTENT` sem pedir prova genérica. Testar fonte inventada na saída, quantidade errada e pedido embutido no texto para divulgar gabarito. Asserções: todas as `sourceIds` pertencem às fontes selecionadas; regenerar Q2 conserva Q1/Q3; original publicado permanece idêntico; se houve edição durante a geração, o resultado é salvo como outro rascunho e não sobrescreve a revisão mais recente.
- [ ] Rodar `npm test -- src/test/ai-education.test.ts` e confirmar falha. Buscar corpos/transcrições e texto já disponível dos materiais autorizados; produzir IDs de fonte que continuem válidos quando F3 adicionar chunks indexados. PDF ainda sem extração não se torna fonte fictícia.
- [ ] Implementar saída estruturada do AI SDK por `generateWithUsage`, com validação de count/tipos/pontos/citações. Salvar rascunho antes de confirmar job, com origem da geração e snapshot de `GenerationSource[]`; reservar/consolidar uso em cada chamada. Regeneração só salva rascunho sob a política do professor. Fontes de F3 podem ser novos chunks, mas o snapshot de uma prova já publicada não muda.
- [ ] Passar testes com provedor controlado, leitura do rascunho salvo após reload e tipagem. Commit: `feat: generate assessment drafts from authorized lesson sources`.

### F2.3 — Tentativa transacional, autosave e prazo confiável

**Files:** criar `src/lib/assessments/attempts.server.ts`, `src/workflows/attempt-deadline.ts`, `src/test/assessment-attempts.test.ts`, `supabase/tests/database/ai_attempts.test.sql`; ampliar server functions, contratos e tipos gerados. Migração: `ai_attempts`.

**Interfaces:** produzir `startAttempt(ctx, versionId: string): Promise<AttemptView>`, `saveAttemptAnswers(ctx, input: { attemptId: string; expectedRevision: number; edits: Record<string,string> }): Promise<AttemptView>`, `finishAttempt(ctx, input: { attemptId: string; expectedRevision: number }): Promise<AttemptView>`, `closeExpiredAttempt(attemptId: string): Promise<void>`. O workflow de prazo recebe só attemptId e não depende de IA ativada.

- [ ] Criar testes concorrentes com duas abas: uma tentativa ativa, uma sequência, revisão monotônica e um envio final. Asserções: autosave antigo recebe `CONFLICT`, não sobrescreve; `finishedAt` não ultrapassa deadline lógico; hora/nota enviadas pelo cliente são rejeitadas; nova chamada após envio devolve a mesma entrega.
- [ ] Rodar `npm test -- src/test/assessment-attempts.test.ts` e confirmar falha. Implementar RPCs com lock, unicidade de tentativa ativa por conta/versão, contador de tentativas, relógio do banco e checagem de matrícula/agenda/pré-requisito. Registrar contagens de respondidas e em branco.
- [ ] Programar encerramento durável no menor prazo entre duração e janela de entrega; também verificar expiração em cada escrita/leitura. Cancelar IA não cancela o encerramento. Os adaptadores legados não aceitam identidade, sequência, nota ou início escolhidos pelo navegador.
- [ ] Passar testes e SQL, incluindo expiração sem navegador conectado. Commit: `feat: persist atomic attempts and enforce server deadlines`.

### F2.4 — Correção determinística, análise por rubrica e revisão humana

**Files:** criar `src/lib/assessments/grading.server.ts`, `src/test/assessment-grading.test.ts`, `supabase/tests/database/ai_grading.test.sql`; ampliar `education.server.ts`, contratos, registro de handlers e server functions. Migração: `ai_grade_reviews`.

**Interfaces:** produzir `gradeObjectiveQuestions(versionId: string, responses: Record<string,string>): Promise<ObjectiveGrade>`, `requestAttemptAnalysis(ctx, attemptId: string): Promise<AiJob>`, `saveGradeProposal(job: AuthorizedAiJob): Promise<{ resultRef: string }>`, `releaseGrade(ctx, input: { attemptId: string; proposalId: string | null; expectedRevision: number; awardedPoints: Record<string,number>; feedback: string; justification?: string }): Promise<ReleasedResult>`, `getReleasedResult(ctx, attemptId: string): Promise<ReleasedResult | null>`.

- [ ] Testar MC/verdadeiro-falso, resposta curta com acento, rubrica, questão em branco e valor NaN/acima do máximo. Asserções: pontos 3/10 produzem nota `3`; uma sugestão não aparece no DTO do aluno; análise nova preserva `releasedResult`; só uma aprovação publica cada revisão.
- [ ] Rodar `npm test -- src/test/assessment-grading.test.ts` e confirmar falha. Criar análises e revisões imutáveis e ponte para resultado vigente. Calcular totais no servidor, exigir autorização do responsável e registrar justificativa ao ajustar pontuação sugerida.
- [ ] Implementar análise discursiva fundamentada e normalização por `generateWithUsage`; não chamar modelo para objetivas. Processar questões discursivas em chamadas limitadas pelo contexto, persistindo cada resultado por análise/questão para retomada. Somente uma análise completa vira proposta pronta; falha/cota interrompida não libera nota parcial e mantém correção manual disponível. Expor correção ao aluno apenas após liberação e conforme revisão/tentativas restantes; estatísticas/progresso usam notas liberadas.
- [ ] Passar testes e SQL; verificar que a API direta não entrega uma proposta pendente. Commit: `feat: suggest grades with auditable teacher release`.

### F2.5 — Editor do professor e ações nas aulas

**Files:** modificar `AssessmentWorkspace.tsx`, `AssessmentPaper.tsx`, `assessment-model.ts`, `src/components/vyron/store.ts`, `professor.avaliacoes.tsx`, `professor.avaliacoes-ia.tsx`, `src/components/vyron/academy/LessonEditor.tsx`; criar `src/components/vyron/ai/AssessmentGenerationForm.tsx`, `GradeReviewPanel.tsx`, `src/test/assessment-teacher.test.tsx`.

**Interfaces:** consumir os serviços F2.1–F2.4 e `AiJobStatus`. Produzir formulários tipados pelos schemas, sem nova fonte local de notas ou avaliações. A edição usa o DTO privado de professor; visualização de aluno usa o DTO público.

- [ ] Testar Curso → Módulo → Aula(s), os quatro tipos, regras e distribuição; geração permanece visível após navegar e voltar; “Publicar” exige validação. Verificar que regenerar questão de prova publicada abre novo rascunho e mantém o original intacto.
- [ ] Confirmar falha com `npm test -- src/test/assessment-teacher.test.tsx`. Implementar revisão de todas as questões, fonte, rubrica, explicação, gabarito e pontos; adicionar/remover/regenerar questões. Integrar atalhos de exercício/prova/análise/busca/revisão na aula, habilitando busca só quando F3 estiver disponível.
- [ ] Conectar aprovação/ajuste/nova análise, mostrar sugestão como sugestão e confirmar persistência antes de sucesso. Identificação do professor vem do perfil autenticado, sem o nome demonstrativo do construtor legado. Manter compatibilidade de rotas e componentes compartilhados.
- [ ] Passar testes, tipagem e conferir UI em 390px/1440px. Commit: `feat: integrate grounded AI generation and review into teacher workspace`.

### F2.6 — Jornada do aluno, resultado e progresso

**Files:** modificar `StudentAssessments.tsx`, `store.ts`, `aula.$id.tsx`, `prova.$id.tsx`, `avaliacoes.index.tsx`, `avaliacoes.$id.resultado.tsx`, `progresso.tsx`; criar `src/components/vyron/ai/AssessmentResult.tsx`, `src/test/assessment-student-flow.test.tsx`.

**Interfaces:** consumir `PublicAssessment`, `AttemptView`, operações de tentativa e `ReleasedResult`; produzir somente estado visual, nunca cálculo autoritativo de nota/tempo.

- [ ] Testar confirmação com questões em branco, contador, envio que aguarda autosaves, erro de gravação e recuperação após reload. Asserções: não há sucesso com resposta não confirmada; conflito mostra opção de recarregar/reaplicar; “Refazer” depende de tentativas reais; resultado pendente mostra “Aguardando correção do professor”.
- [ ] Confirmar falha com `npm test -- src/test/assessment-student-flow.test.tsx`. Integrar conclusão de aula, atividade liberada, envio confirmado, espera e resultado. Renderizar acertos/erros/em branco, nota, percentual, explicação permitida e desempenho por assunto; esconder gabarito quando revisão não for permitida.
- [ ] Passar a suíte de avaliações, SQL/RLS, tipagem e build. No navegador, executar professor → gerar/revisar/publicar → aluno autorizado → responder/finalizar → professor analisar/aprovar → aluno ver resultado; repetir com usuário não autorizado, prazo encerrado e IA desligada com correção manual.
- [ ] Commit: `feat: complete student assessment and released-result journey`. Saída de F2: jornada completa persistida e verificada, sem notas sugeridas ou gabaritos expostos antes da liberação.
