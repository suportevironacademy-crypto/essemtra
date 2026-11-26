import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { AiPolicyContext } from "@/lib/ai/contracts";
import { aiErrorCodeSchema } from "@/lib/ai/contracts";
import { AiError } from "@/lib/ai/errors";
import {
  attemptFinishSchema,
  attemptSaveSchema,
  attemptStartSchema,
  attemptViewSchema,
} from "./contracts";
import type { AttemptView } from "./contracts";
import { assessmentResult } from "./repository.server";
function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success)
    throw new AiError("INVALID_INPUT", "Confira as respostas e a revisão confirmada da tentativa.");
  return result.data;
}
async function ensureDeadline(ctx: AiPolicyContext, attempt: AttemptView): Promise<void> {
  if (attempt.status !== "active") return;
  const claim = z
    .object({ token: z.string().uuid().optional() })
    .strict()
    .parse(
      assessmentResult(
        await supabaseAdmin.rpc("assessment_claim_deadline", {
          p_actor: ctx.actor.userId,
          p_id: attempt.id,
        }),
      ),
    );
  if (!claim.token) return;
  let runId: string | null = null;
  try {
    runId = await (await import("./deadline-dispatch.server")).dispatchAttemptDeadline(attempt.id);
  } catch {
    /* The SQL sweep and every read/write still enforce the committed deadline. */
  }
  const recorded = await supabaseAdmin.rpc("assessment_record_deadline", {
    p_id: attempt.id,
    p_token: claim.token,
    p_run: runId!,
  });
  if (recorded.error) assessmentResult(recorded);
}
export async function startAttempt(ctx: AiPolicyContext, versionId: string): Promise<AttemptView> {
  if (ctx.execution.mode !== "session")
    throw new AiError("FORBIDDEN", "Inicie a tentativa na sua sessão.");
  parse(attemptStartSchema, { versionId });
  const result = z
    .object({
      attempt: attemptViewSchema.optional(),
      errorCode: aiErrorCodeSchema.nullable().optional(),
    })
    .strict()
    .parse(
      assessmentResult(
        await supabaseAdmin.rpc("assessment_start_attempt", {
          p_actor: ctx.actor.userId,
          p_version: versionId,
        }),
      ),
    );
  if (result.errorCode)
    throw new AiError(
      result.errorCode,
      result.errorCode === "LIMIT_REACHED"
        ? "Você já utilizou as tentativas disponíveis."
        : "O prazo desta avaliação foi encerrado.",
    );
  if (!result.attempt)
    throw new AiError("PROVIDER_UNAVAILABLE", "Não foi possível confirmar o início da tentativa.");
  await ensureDeadline(ctx, result.attempt);
  return result.attempt;
}
export async function getAttempt(ctx: AiPolicyContext, attemptId: string): Promise<AttemptView> {
  parse(z.string().uuid(), attemptId);
  const attempt = attemptViewSchema.parse(
    assessmentResult(
      await supabaseAdmin.rpc("assessment_get_attempt", {
        p_actor: ctx.actor.userId,
        p_id: attemptId,
      }),
    ),
  );
  await ensureDeadline(ctx, attempt);
  return attempt;
}
export async function saveAttemptAnswers(
  ctx: AiPolicyContext,
  input: { attemptId: string; expectedRevision: number; edits: Record<string, string> },
): Promise<AttemptView> {
  const data = parse(attemptSaveSchema, input);
  const result = z
    .object({ attempt: attemptViewSchema, expired: z.boolean() })
    .strict()
    .parse(
      assessmentResult(
        await supabaseAdmin.rpc("assessment_save_answers", {
          p_actor: ctx.actor.userId,
          p_id: data.attemptId,
          p_expected: data.expectedRevision,
          p_edits: data.edits,
        }),
      ),
    );
  if (result.expired)
    throw new AiError(
      "ATTEMPT_EXPIRED",
      "O prazo encerrou. As últimas respostas confirmadas foram entregues.",
    );
  return result.attempt;
}
export async function finishAttempt(
  ctx: AiPolicyContext,
  input: { attemptId: string; expectedRevision: number },
): Promise<AttemptView> {
  const data = parse(attemptFinishSchema, input);
  const attempt = attemptViewSchema.parse(
    assessmentResult(
      await supabaseAdmin.rpc("assessment_finish_attempt", {
        p_actor: ctx.actor.userId,
        p_id: data.attemptId,
        p_expected: data.expectedRevision,
      }),
    ),
  );
  await (await import("@/lib/academy/events.server")).dispatchCommittedEvents(attempt.id);
  return attempt;
}
export async function closeExpiredAttempt(attemptId: string): Promise<void> {
  parse(z.string().uuid(), attemptId);
  const result = await supabaseAdmin.rpc("assessment_close_expired", { p_id: attemptId });
  if (result.error) assessmentResult(result);
  await (await import("@/lib/academy/events.server")).dispatchCommittedEvents(attemptId);
}
export async function closeExpiredAttempts(): Promise<number> {
  return z
    .number()
    .int()
    .nonnegative()
    .parse(
      assessmentResult(await supabaseAdmin.rpc("assessment_close_expired_batch", { p_limit: 100 })),
    );
}
export async function attemptDeadlineState(
  attemptId: string,
): Promise<{ done: boolean; waitMs: number }> {
  parse(z.string().uuid(), attemptId);
  return z
    .object({ done: z.boolean(), waitMs: z.number().int().nonnegative() })
    .strict()
    .parse(
      assessmentResult(await supabaseAdmin.rpc("assessment_deadline_state", { p_id: attemptId })),
    );
}
