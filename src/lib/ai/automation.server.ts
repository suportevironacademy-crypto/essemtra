import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { domainEventSchema } from "@/lib/academy/events-contracts";
import type { DomainEvent } from "@/lib/academy/events-contracts";
import { assessmentResult } from "@/lib/assessments/repository.server";
import { getTeacherGradingContext } from "@/lib/assessments/grading.server";
import { actorFromContext, authorizeAiAction } from "./policy.server";
import { loadInternalAiConfig } from "./config.server";
import {
  getGenerationSources,
  requestAssessmentGeneration,
  requestAttemptAnalysis,
} from "./education.server";
import type { AiPolicyContext } from "./contracts";
import { AiError } from "./errors";
const internalEventSchema = domainEventSchema
  .extend({
    execution_token: z.string().uuid().nullable(),
    lease_expires_at: z.string().nullable(),
  })
  .strip();
function operation(event: DomainEvent) {
  return event.type === "lesson_published"
    ? ("generate_exam" as const)
    : event.type === "live_lesson_ended"
      ? ("generate_exercise" as const)
      : ("analyze_attempt" as const);
}
function flag(event: DomainEvent) {
  return event.type === "lesson_published"
    ? ("onLessonPublished" as const)
    : event.type === "live_lesson_ended"
      ? ("onLiveEnded" as const)
      : ("onAttemptSubmitted" as const);
}
export async function ensureAiEventDispatch(eventId: string): Promise<void> {
  const claim = await supabaseAdmin.rpc("ai_claim_event_dispatch", { p_id: eventId });
  if (claim.error || !claim.data) return;
  let run: string | null = null;
  try {
    run = await (await import("./event-dispatch.server")).dispatchAiEventWorkflow(eventId);
  } catch {
    /* Persisted outbox is recovered explicitly or by the activity center. */
  }
  await supabaseAdmin.rpc("ai_record_event_dispatch", {
    p_id: eventId,
    p_token: claim.data,
    ...(run ? { p_run: run } : {}),
  });
}
export async function dispatchAiEvent(eventId: string): Promise<{ jobId: string | null }> {
  if (!z.string().uuid().safeParse(eventId).success)
    throw new AiError("INVALID_INPUT", "Evento inválido.");
  const claimed = await supabaseAdmin.rpc("ai_claim_domain_event", { p_id: eventId });
  if (claimed.error) assessmentResult(claimed);
  if (!claimed.data) throw new AiError("CONFLICT", "Outra execução está processando o evento.");
  const event = internalEventSchema.parse(claimed.data);
  if (event.status !== "dispatching") return { jobId: event.job_id };
  const token = event.execution_token!;
  try {
    const ctx: AiPolicyContext = {
      actor: await actorFromContext({ userId: event.responsible_id, supabase: supabaseAdmin }),
      supabase: supabaseAdmin,
      execution: { mode: "worker", jobId: event.id },
    };
    const config = (await loadInternalAiConfig()).document;
    if (!config.automations[flag(event)])
      throw new AiError("TOOL_DISABLED", "Esta automação foi desativada.");
    await authorizeAiAction(ctx, operation(event), event.scope);
    if (!event.job_id) {
      if (event.type === "attempt_submitted") {
        const context = await getTeacherGradingContext(ctx, event.entity_id);
        if (
          context.attempt.releasedResult ||
          !context.questions.some(
            (question) =>
              question.kind === "essay" && (context.attempt.responses[question.id] ?? "").trim(),
          )
        ) {
          assessmentResult(
            await supabaseAdmin.rpc("ai_finish_domain_event", {
              p_id: event.id,
              p_token: token,
              p_status: "cancelled",
              p_reason: "analysis_not_required",
            }),
          );
          return { jobId: null };
        }
        await requestAttemptAnalysis(
          ctx,
          event.entity_id,
          `automation:${event.id}`,
          "analyze_attempt",
          event.id,
        );
      } else {
        const row = assessmentResult(
          await supabaseAdmin
            .from("academy_lessons")
            .select("id,version,status,kind,title,ended_at")
            .eq("id", event.entity_id)
            .limit(1),
        )[0];
        if (
          !row ||
          row.version !== event.entity_version ||
          row.status !== "published" ||
          (event.type === "live_lesson_ended" && (row.kind !== "live" || !row.ended_at))
        )
          throw new AiError("CONTENT_NOT_READY", "A versão da aula mudou.");
        const sources = await getGenerationSources(ctx, event.scope);
        if (!sources.length)
          throw new AiError(
            "INSUFFICIENT_CONTENT",
            "Cadastre texto, transcrição ou material extraído para esta aula.",
          );
        const suffix =
          event.type === "lesson_published" ? "Prova para revisão" : "Exercício para revisão";
        let title = `${row.title} — ${suffix}`.slice(0, 300);
        if (/[\uD800-\uDBFF]$/.test(title)) title = title.slice(0, -1);
        await requestAssessmentGeneration(
          ctx,
          {
            scope: event.scope,
            action: "generate",
            draftId: null,
            expectedDraftRevision: null,
            questionId: null,
            title,
            kind: event.type === "lesson_published" ? "exam" : "exercise",
            count: 5,
            difficulty: "easy",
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
                count: 5,
                points: 1,
                lessonId: event.entity_id,
                topic: null,
              },
            ],
            idempotencyKey: `automation:${event.id}`,
          },
          event.id,
        );
      }
    }
    const linked = assessmentResult(
      await supabaseAdmin.from("ai_domain_events").select("job_id").eq("id", event.id).limit(1),
    )[0];
    if (!linked?.job_id)
      throw new AiError("WORKER_UNAVAILABLE", "A tarefa ainda não foi confirmada.");
    assessmentResult(
      await supabaseAdmin.rpc("ai_finish_domain_event", {
        p_id: event.id,
        p_token: token,
        p_status: "dispatched",
      }),
    );
    return { jobId: linked.job_id };
  } catch (error) {
    const code = error instanceof AiError ? error.code : "WORKER_UNAVAILABLE";
    const transient = ["PROVIDER_UNAVAILABLE", "WORKER_UNAVAILABLE"].includes(code),
      status =
        code === "INSUFFICIENT_CONTENT"
          ? "needs_content"
          : transient && event.attempt_count < 3
            ? "pending"
            : [
                  "AI_DISABLED",
                  "TOOL_DISABLED",
                  "FORBIDDEN",
                  "UNAUTHORIZED",
                  "CONTENT_NOT_READY",
                  "CONFLICT",
                ].includes(code)
              ? "cancelled"
              : "failed";
    await supabaseAdmin.rpc("ai_finish_domain_event", {
      p_id: event.id,
      p_token: token,
      p_status: status,
      p_error: code,
      p_reason:
        code === "INSUFFICIENT_CONTENT" ? "missing_official_content" : "dispatch_unavailable",
    });
    if (transient) throw new AiError(code, "O evento permanece registrado para recuperação.");
    return { jobId: null };
  }
}
export async function aiEventExecutionState(
  id: string,
): Promise<{ done: boolean; jobId: string | null }> {
  const row = assessmentResult(
    await supabaseAdmin.from("ai_domain_events").select("status,job_id").eq("id", id).limit(1),
  )[0];
  if (!row) throw new AiError("NOT_FOUND", "Evento não encontrado.");
  return { done: !["pending", "dispatching"].includes(row.status), jobId: row.job_id };
}
export async function recoverPendingAiEvents(
  ctx: AiPolicyContext,
  input: { courseId?: string; limit: number },
): Promise<{ resumed: string[] }> {
  const parsed = z
    .object({ courseId: z.string().uuid().optional(), limit: z.number().int().min(1).max(50) })
    .strict()
    .safeParse(input);
  if (!parsed.success) throw new AiError("INVALID_INPUT", "Selecione um curso e um limite válido.");
  const { assertDomainAccess } = await import("./policy.server");
  await assertDomainAccess(
    ctx,
    { lessonIds: [], ...(parsed.data.courseId ? { courseId: parsed.data.courseId } : {}) },
    "teach",
  );
  let request = ctx.supabase
    .from("ai_domain_events")
    .select("id,scope,status,run_id")
    .in("status", ["pending", "dispatching"])
    .order("created_at")
    .order("id")
    .limit(parsed.data.limit);
  if (parsed.data.courseId) request = request.eq("scope->>courseId", parsed.data.courseId);
  const events = assessmentResult(await request),
    resumed: string[] = [];
  for (const event of events) {
    const scope = (await import("./contracts")).aiScopeSchema.parse(event.scope);
    await assertDomainAccess(ctx, scope, "teach");
    if (event.run_id) {
      let status: string;
      try {
        status = await (await import("./event-dispatch.server")).aiEventWorkflowState(event.run_id);
      } catch {
        continue;
      }
      if (!["completed", "failed", "cancelled"].includes(status)) continue;
      const reset = await supabaseAdmin.rpc("ai_recover_event_dispatch", {
        p_id: event.id,
        p_run: event.run_id,
      });
      if (reset.error || !reset.data) continue;
    }
    await ensureAiEventDispatch(event.id);
    const stored = assessmentResult(
      await ctx.supabase.from("ai_domain_events").select("run_id").eq("id", event.id).limit(1),
    )[0];
    if (stored?.run_id) resumed.push(event.id);
  }
  return { resumed };
}
