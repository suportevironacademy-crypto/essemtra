import { contentIndexPayloadSchema } from "./retrieval-contracts";
import { supportJobPayloadSchema } from "@/lib/support/contracts";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Database, Json } from "@/integrations/supabase/types";
import { aiErrorCodeSchema, aiJobSchema, aiRequestSchema } from "./contracts";
import type { AiJob, AiOperation, AiPolicyContext, AiRequest } from "./contracts";
import type { InternalAiConfig } from "./config.server";
import { loadInternalAiConfig, testProviderConnection } from "./config.server";
import { actorFromContext, assertDomainAccess, authorizeAiAction } from "./policy.server";
import { AiError } from "./errors";
import {
  attemptAnalysisPayloadSchema,
  generationJobPayloadSchema,
} from "@/lib/assessments/contracts";

export type AuthorizedAiJob = {
  job: AiJob;
  ctx: AiPolicyContext;
  config: InternalAiConfig;
  payload: unknown;
  executionToken: string;
};
export type AiJobHandler = (input: AuthorizedAiJob) => Promise<{ resultRef: string | null }>;
const payloadSchemas: Partial<Record<AiOperation, z.ZodTypeAny>> = {
  support_chat: supportJobPayloadSchema,
  test_connection: z.object({}).strict(),
  index_content: contentIndexPayloadSchema,
  extract_material: z
    .object({ materialId: z.string().uuid(), revision: z.number().int().positive() })
    .strict(),
  generate_exam: generationJobPayloadSchema,
  generate_exercise: generationJobPayloadSchema,
  create_review: generationJobPayloadSchema,
  analyze_attempt: attemptAnalysisPayloadSchema,
  analyze_answers: attemptAnalysisPayloadSchema,
};
const handlers = new Map<AiOperation, AiJobHandler>([
  ["support_chat", async (input) => (await import("./support.server")).answerSupportMessage(input)],
  [
    "index_content",
    async (input) => (await import("./retrieval.server")).indexAuthorizedContent(input),
  ],
  [
    "extract_material",
    async (input) => (await import("./materials.server")).extractMaterial(input),
  ],
  [
    "test_connection",
    async ({ job, ctx }) => {
      const result = await testProviderConnection(ctx, { configVersion: job.configVersion });
      if (result.status !== "ok")
        throw new AiError(
          aiErrorCodeSchema.safeParse(result.errorCode).success
            ? aiErrorCodeSchema.parse(result.errorCode)
            : "PROVIDER_UNAVAILABLE",
          "Não foi possível validar a conexão.",
        );
      return { resultRef: `configuration:${job.configVersion}` };
    },
  ],
  ...(["generate_exam", "generate_exercise", "create_review"] as const).map(
    (operation) =>
      [
        operation,
        async (input: AuthorizedAiJob) =>
          (await import("./education.server")).generateAssessmentDraft(input),
      ] as const,
  ),
  ...(["analyze_attempt", "analyze_answers"] as const).map(
    (operation) =>
      [
        operation,
        async (input: AuthorizedAiJob) =>
          (await import("./education.server")).saveGradeProposal(input),
      ] as const,
  ),
]);
export function registerAiHandler(operation: AiOperation, handler: AiJobHandler): void {
  if (!payloadSchemas[operation])
    throw new AiError(
      "WORKER_UNAVAILABLE",
      "Esta operação ainda não possui um contrato de entrada.",
    );
  handlers.set(operation, handler);
}
function registered(operation: AiOperation): { schema: z.ZodTypeAny; handler: AiJobHandler } {
  const schema = payloadSchemas[operation],
    handler = handlers.get(operation);
  if (!schema || !handler)
    throw new AiError("WORKER_UNAVAILABLE", "Esta operação ainda não está disponível.");
  return { schema, handler };
}
function checked<T>(result: { data: T | null; error: { message: string } | null }): T {
  if (result.error) {
    const code = aiErrorCodeSchema.safeParse(result.error.message);
    throw new AiError(
      code.success ? code.data : "WORKER_UNAVAILABLE",
      "Não foi possível atualizar esta tarefa.",
    );
  }
  if (result.data === null)
    throw new AiError("WORKER_UNAVAILABLE", "A tarefa está sendo processada por outra execução.");
  return result.data;
}
type JobRow = Database["public"]["Tables"]["ai_jobs"]["Row"];
function publicJob(row: JobRow): AiJob {
  return aiJobSchema.parse({
    id: row.id,
    actorId: row.actor_id,
    operation: row.operation,
    scope: row.scope,
    status: row.status,
    configVersion: row.config_version,
    progress: row.progress,
    attemptCount: row.attempt_count,
    resultRef: row.result_ref,
    runId: row.run_id,
    errorCode: row.error_code,
    createdAt: row.created_at,
    finishedAt: row.finished_at,
  });
}
async function storedJob(id: string): Promise<AiJob> {
  if (!z.string().uuid().safeParse(id).success)
    throw new AiError("INVALID_INPUT", "Tarefa inválida.");
  const { data, error } = await supabaseAdmin
    .from("ai_jobs")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new AiError("WORKER_UNAVAILABLE", "Não foi possível consultar a tarefa.");
  if (!data) throw new AiError("NOT_FOUND", "Tarefa não encontrada.");
  return publicJob(data);
}
async function assertJobReader(ctx: AiPolicyContext, job: AiJob): Promise<void> {
  if (job.actorId !== ctx.actor.userId) await assertDomainAccess(ctx, { lessonIds: [] }, "admin");
  const access =
    job.operation === "test_connection"
      ? "admin"
      : [
            "generate_exercise",
            "generate_exam",
            "analyze_attempt",
            "analyze_answers",
            "create_review",
            "extract_material",
            "index_content",
          ].includes(job.operation)
        ? "teach"
        : "read";
  await assertDomainAccess(ctx, job.scope, access);
}
export async function getAiJob(ctx: AiPolicyContext, id: string): Promise<AiJob> {
  const job = await storedJob(id);
  await assertJobReader(ctx, job);
  return job;
}
async function dispatch(job: AiJob): Promise<AiJob> {
  if (["succeeded", "failed", "cancelled"].includes(job.status)) return job;
  const claim = await supabaseAdmin.rpc("ai_claim_dispatch", { p_id: job.id });
  if (claim.error) checked(claim);
  if (!claim.data) return storedJob(job.id);
  let runId: string | null = null;
  try {
    const { dispatchAiWorkflow } = await import("./dispatch.server");
    runId = await dispatchAiWorkflow(job.id);
  } catch {
    /* The persisted request remains recoverable after an unconfirmed start. */
  }
  checked(
    await supabaseAdmin.rpc("ai_record_dispatch", {
      p_id: job.id,
      p_token: claim.data,
      p_run: runId!,
    }),
  );
  return storedJob(job.id);
}
export async function enqueueAiJob(ctx: AiPolicyContext, request: AiRequest): Promise<AiJob> {
  const parsed = aiRequestSchema.safeParse(request);
  if (!parsed.success) throw new AiError("INVALID_INPUT", "Solicitação inválida.");
  const { schema } = registered(parsed.data.operation);
  const payload = schema.safeParse(parsed.data.payload);
  if (!payload.success) throw new AiError("INVALID_INPUT", "Dados da tarefa inválidos.");
  await authorizeAiAction(ctx, parsed.data.operation, parsed.data.scope);
  const config = await loadInternalAiConfig();
  const job = aiJobSchema.parse(
    checked(
      await supabaseAdmin.rpc("ai_enqueue_job", {
        p_actor: ctx.actor.userId,
        p_request: { ...parsed.data, payload: payload.data } as Json,
        p_config: config.document.version,
      }),
    ),
  );
  const result = await dispatch(job);
  await assertJobReader(ctx, result);
  return result;
}
export async function retryAiJob(ctx: AiPolicyContext, id: string): Promise<AiJob> {
  const job = await getAiJob(ctx, id);
  registered(job.operation);
  await authorizeAiAction(ctx, job.operation, job.scope);
  const retry = aiJobSchema.parse(
    checked(await supabaseAdmin.rpc("ai_retry_job", { p_actor: ctx.actor.userId, p_id: id })),
  );
  if (retry.runId && ["queued", "running", "retrying"].includes(retry.status)) {
    try {
      const { aiWorkflowState } = await import("./dispatch.server");
      if (["failed", "cancelled", "completed"].includes(await aiWorkflowState(retry.runId)))
        checked(await supabaseAdmin.rpc("ai_recover_dispatch", { p_id: id, p_run: retry.runId }));
    } catch {
      throw new AiError(
        "WORKER_UNAVAILABLE",
        "Não foi possível confirmar o executor. Tente retomar novamente.",
      );
    }
  }
  return dispatch(retry);
}
export async function runAiJob(jobId: string): Promise<{ resultRef: string | null }> {
  const initial = await storedJob(jobId);
  checked(await supabaseAdmin.rpc("ai_recover_interrupted_usage", { p_job: jobId }));
  if (initial.status === "succeeded") return { resultRef: initial.resultRef };
  let ctx: AiPolicyContext, config: InternalAiConfig, registration: ReturnType<typeof registered>;
  try {
    registration = registered(initial.operation);
    ctx = {
      actor: await actorFromContext({ userId: initial.actorId, supabase: supabaseAdmin }),
      supabase: supabaseAdmin,
      execution: { mode: "worker", jobId },
    };
    await authorizeAiAction(ctx, initial.operation, initial.scope);
    config = await loadInternalAiConfig(initial.configVersion);
  } catch (error) {
    const code = error instanceof AiError ? error.code : "WORKER_UNAVAILABLE";
    await supabaseAdmin.rpc("ai_reject_job", { p_id: jobId, p_error: code });
    throw new AiError(code, "A tarefa não pode mais ser executada neste contexto.");
  }
  const { schema, handler } = registration;
  const claimed = z
    .object({
      terminal: z.boolean(),
      job: aiJobSchema,
      token: z.string().uuid().optional(),
      payload: z.unknown().optional(),
    })
    .parse(checked(await supabaseAdmin.rpc("ai_claim_job", { p_id: jobId })));
  if (claimed.terminal) {
    if (claimed.job.status === "succeeded") return { resultRef: claimed.job.resultRef };
    throw new AiError(claimed.job.errorCode ?? "CONFLICT", "Esta tarefa foi encerrada.");
  }
  const token = claimed.token!;
  ctx = { ...ctx, execution: { mode: "worker", jobId, token } };
  try {
    const payload = schema.safeParse(claimed.payload);
    if (!payload.success) throw new AiError("INVALID_INPUT", "Dados da tarefa inválidos.");
    const result = z
      .object({ resultRef: z.string().max(500).nullable() })
      .strict()
      .parse(
        await handler({
          job: claimed.job,
          ctx,
          config,
          payload: payload.data,
          executionToken: token,
        }),
      );
    await authorizeAiAction(ctx, initial.operation, initial.scope);
    await loadInternalAiConfig(initial.configVersion);
    const finished = aiJobSchema.parse(
      checked(
        await supabaseAdmin.rpc("ai_finish_job", {
          p_id: jobId,
          p_token: token,
          p_result: result.resultRef!,
          p_error: null!,
          p_retry: false,
        }),
      ),
    );
    return { resultRef: finished.resultRef };
  } catch (error) {
    const code = error instanceof AiError ? error.code : "WORKER_UNAVAILABLE";
    const retry = ["PROVIDER_UNAVAILABLE", "WORKER_UNAVAILABLE"].includes(code);
    await supabaseAdmin.rpc("ai_finish_job", {
      p_id: jobId,
      p_token: token,
      p_result: null!,
      p_error: code,
      p_retry: retry,
    });
    throw new AiError(code, "A tarefa não foi concluída. Consulte o status para continuar.");
  }
}
// Internal status for the durable orchestrator; never exported as a browser endpoint.
export async function aiJobExecutionState(
  id: string,
): Promise<{ done: boolean; resultRef: string | null }> {
  const job = await storedJob(id);
  return {
    done: ["succeeded", "failed", "cancelled"].includes(job.status),
    resultRef: job.resultRef,
  };
}
export async function reconcileAiJob(ctx: AiPolicyContext, jobId: string): Promise<AiJob> {
  const job = await getAiJob(ctx, jobId);
  checked(await supabaseAdmin.rpc("ai_recover_interrupted_usage", { p_job: jobId }));
  if (
    ["succeeded", "cancelled"].includes(job.status) ||
    job.attemptCount >= 3 ||
    (job.status === "failed" &&
      !["PROVIDER_UNAVAILABLE", "WORKER_UNAVAILABLE"].includes(job.errorCode ?? ""))
  )
    return job;
  try {
    await authorizeAiAction(ctx, job.operation, job.scope);
    const auto = await supabaseAdmin.rpc("ai_assert_automation_job", { p_job: job.id });
    if (auto.error) checked(auto);
    await loadInternalAiConfig(job.configVersion);
  } catch (error) {
    const code = error instanceof AiError ? error.code : "WORKER_UNAVAILABLE";
    if (
      [
        "AI_DISABLED",
        "TOOL_DISABLED",
        "FORBIDDEN",
        "CONFLICT",
        "UNAUTHORIZED",
        "CONTENT_NOT_READY",
      ].includes(code)
    )
      return aiJobSchema.parse(
        checked(
          await supabaseAdmin.rpc("ai_cancel_unfinished_job", {
            p_actor: ctx.actor.userId,
            p_id: job.id,
            p_error: code,
          }),
        ),
      );
    throw error;
  }
  return retryAiJob(ctx, job.id);
}
