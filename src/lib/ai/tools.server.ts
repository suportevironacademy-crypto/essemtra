import { createHash, randomUUID } from "node:crypto";
import { tool } from "ai";
import type { ToolSet } from "ai";
import { z } from "zod";
import type { AiOperation, AiPolicyContext, AiScope } from "./contracts";
import { actorFromContext, assertDomainAccess, authorizeAiAction } from "./policy.server";
import { loadInternalAiConfig } from "./config.server";
import { getStudentContext, getSupportSection } from "./support-context.server";
import { searchLessons, searchMaterials } from "./retrieval.server";
import { recommendContent } from "./recommendations.server";
import { searchHelp } from "@/lib/support/help.server";
import { requestAssessmentGeneration, requestAttemptAnalysis } from "./education.server";
import { getTeacherAssessment } from "@/lib/assessments/repository.server";
import { getTeacherGradingContext } from "@/lib/assessments/grading.server";
import { AiError } from "./errors";
export type RegisteredToolSet = ToolSet;
const empty = z.object({}).strict();
const search = z
  .object({
    query: z.string().trim().min(1).max(2000),
    limit: z.number().int().min(1).max(10).default(5),
  })
  .strict();
const generation = z
  .object({
    title: z.string().trim().min(1).max(300),
    count: z.number().int().min(1).max(10),
    difficulty: z.enum(["easy", "medium", "hard"]),
  })
  .strict();
function withinScope(actual: AiScope, captured: AiScope) {
  return (
    (!captured.courseId || actual.courseId === captured.courseId) &&
    (!captured.classId || actual.classId === captured.classId) &&
    (!captured.lessonIds.length || actual.lessonIds.every((id) => captured.lessonIds.includes(id)))
  );
}
export async function getSupportTools(
  ctx: AiPolicyContext,
  scope: AiScope,
): Promise<RegisteredToolSet> {
  await assertDomainAccess(ctx, scope, "read");
  const config = (await loadInternalAiConfig()).document,
    actor = await actorFromContext({ userId: ctx.actor.userId, supabase: ctx.supabase });
  const tools: ToolSet = {};
  const operationKey = (operation: string, input: unknown) =>
    ctx.execution.mode === "worker"
      ? `support:${ctx.execution.jobId}:${operation}:${createHash("sha256").update(JSON.stringify(input)).digest("hex").slice(0, 24)}`
      : randomUUID();
  if (!config.enabled || config.connection.status !== "ok") return tools;
  const guard =
    <T>(operation: AiOperation, execute: (input: T) => Promise<unknown>) =>
    async (input: T) => {
      await authorizeAiAction(ctx, operation, scope);
      return execute(input);
    };
  if (config.permissions.read_student_context)
    tools["read_student_context"] = tool({
      description:
        "Consultar somente o contexto próprio da conta autenticada, com estados de ausência e permissão.",
      inputSchema: empty,
      execute: guard("read_student_context", () => getStudentContext(ctx)),
    });
  if (config.permissions.read_plan)
    tools["read_plan"] = tool({
      description:
        "Consultar somente planos registrados para a conta autenticada. Preço desconhecido permanece ausente.",
      inputSchema: empty,
      execute: guard("read_plan", () => getSupportSection(ctx, "plans")),
    });
  if (config.permissions.read_progress)
    tools["read_progress"] = tool({
      description:
        "Consultar as conclusões reais de aulas da própria conta, nas versões atuais autorizadas.",
      inputSchema: empty,
      execute: guard("read_progress", () => getSupportSection(ctx, "progress")),
    });
  if (config.permissions.read_grades)
    tools["read_grades"] = tool({
      description:
        "Consultar apenas resultados próprios liberados pelo professor e quantidade de entregas pendentes. Nunca obter propostas ou gabaritos.",
      inputSchema: empty,
      execute: guard("read_grades", () => getSupportSection(ctx, "grades")),
    });
  if (config.permissions.search_lessons)
    tools["search_lessons"] = tool({
      description:
        "Buscar aulas oficiais por significado dentro do acesso atual e do contexto selecionado.",
      inputSchema: search,
      execute: guard("search_lessons", (input) =>
        searchLessons(ctx, { ...input, ...(scope.courseId ? { courseId: scope.courseId } : {}) }),
      ),
    });
  if (config.permissions.search_materials)
    tools["search_materials"] = tool({
      description:
        "Buscar por significado somente trechos de arquivos oficiais extraídos e autorizados.",
      inputSchema: search,
      execute: guard("search_materials", (input) =>
        searchMaterials(ctx, { ...input, ...(scope.courseId ? { courseId: scope.courseId } : {}) }),
      ),
    });
  if (config.permissions.recommend_content)
    tools["recommend_content"] = tool({
      description:
        "Selecionar aulas reais com fontes e sinais permitidos. Resultado pendente não é nota e read_grades desativado impede sinal de nota.",
      inputSchema: z
        .object({
          query: z.string().trim().min(1).max(2000).optional(),
          attemptId: z.string().uuid().optional(),
        })
        .strict(),
      execute: guard("recommend_content", (input) => recommendContent(ctx, input)),
    });
  if (config.permissions.support_chat)
    tools["search_help"] = tool({
      description: "Pesquisar somente artigos de ajuda publicados pela administração.",
      inputSchema: z.object({ query: z.string().trim().min(1).max(500) }).strict(),
      execute: guard("support_chat", async (input) =>
        (await searchHelp(ctx, input.query)).slice(0, 5).map((article) => ({
          id: article.id,
          revision: article.revision,
          referenceId: `help:${article.id}:${article.revision}`,
          title: article.title,
          body: article.body.slice(0, 2000),
          truncated: article.body.length > 2000,
          url: `/assistente?helpId=${article.id}`,
        })),
      ),
    });
  if (config.permissions.create_ticket)
    tools["create_ticket"] = tool({
      description:
        "Sugerir encaminhamento humano. Esta ferramenta apenas solicita confirmação na interface e nunca abre chamado.",
      inputSchema: empty,
      execute: guard("create_ticket", async () => ({
        requiresConfirmation: true,
        action: "open_ticket_confirmation",
      })),
    });
  if (actor.roles.some((role) => role === "professor" || role === "admin")) {
    for (const operation of ["generate_exam", "generate_exercise"] as const) {
      if (!config.permissions[operation] || !scope.courseId || !scope.lessonIds.length) continue;
      tools[operation] = tool({
        description:
          "Criar um rascunho fundamentado para o professor revisar. Não publica avaliação nem libera nota.",
        inputSchema: generation,
        execute: guard(operation, async (input) => {
          const job = await requestAssessmentGeneration(ctx, {
            ...input,
            scope,
            action: "generate",
            draftId: null,
            expectedDraftRevision: null,
            questionId: null,
            kind: operation === "generate_exam" ? "exam" : "exercise",
            rules: {
              maxScore: 10,
              durationMinutes: 30,
              attempts: 1,
              allowConsultation: false,
              reviewAnswers: false,
              showExplanations: false,
            },
            distribution: [
              {
                kind: "multiple_choice",
                count: input.count,
                points: 1,
                lessonId: null,
                topic: null,
              },
            ],
            idempotencyKey: operationKey(operation, input),
          });
          return {
            jobId: job.id,
            status: job.status,
            url: `/professor/avaliacoes?jobId=${job.id}`,
            requiresTeacherReview: true,
          };
        }),
      });
    }
    for (const operation of ["analyze_attempt", "analyze_answers"] as const) {
      if (!config.permissions[operation]) continue;
      tools[operation] = tool({
        description:
          "Solicitar análise privada de uma tentativa sob responsabilidade do professor. Não libera resultado.",
        inputSchema: z.object({ attemptId: z.string().uuid() }).strict(),
        execute: guard(operation, async (input) => {
          const context = await getTeacherGradingContext(ctx, input.attemptId),
            actual: AiScope = {
              courseId: context.assessment.courseId,
              ...(context.assessment.classId ? { classId: context.assessment.classId } : {}),
              lessonIds: context.assessment.lessonIds,
            };
          if (!withinScope(actual, scope))
            throw new AiError("FORBIDDEN", "A tentativa não pertence ao contexto selecionado.");
          const job = await requestAttemptAnalysis(
            ctx,
            input.attemptId,
            operationKey(operation, input),
            operation,
          );
          return {
            jobId: job.id,
            status: job.status,
            url: `/professor/avaliacoes?jobId=${job.id}`,
            requiresTeacherReview: true,
          };
        }),
      });
    }
    if (config.permissions.create_review)
      tools["create_review"] = tool({
        description:
          "Criar outro rascunho de revisão a partir de uma avaliação do próprio professor. Nunca publica.",
        inputSchema: generation.extend({ draftId: z.string().uuid() }),
        execute: guard("create_review", async (input) => {
          const base = await getTeacherAssessment(ctx, input.draftId),
            actual: AiScope = {
              courseId: base.courseId,
              ...(base.classId ? { classId: base.classId } : {}),
              lessonIds: base.lessonIds,
            };
          if (!withinScope(actual, scope))
            throw new AiError("FORBIDDEN", "A avaliação não pertence ao contexto selecionado.");
          const job = await requestAssessmentGeneration(ctx, {
            scope: actual,
            action: "create_review",
            draftId: base.id,
            expectedDraftRevision: base.revision,
            questionId: null,
            title: input.title,
            kind: base.kind,
            count: input.count,
            difficulty: input.difficulty,
            rules: base.rules,
            distribution: [
              {
                kind: "multiple_choice",
                count: input.count,
                points: 1,
                lessonId: null,
                topic: null,
              },
            ],
            idempotencyKey: operationKey("create_review", input),
          });
          return {
            jobId: job.id,
            status: job.status,
            url: `/professor/avaliacoes?jobId=${job.id}`,
            requiresTeacherReview: true,
          };
        }),
      });
  }
  return tools;
}
