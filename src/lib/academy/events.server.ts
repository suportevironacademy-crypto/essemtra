import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { AiPolicyContext } from "@/lib/ai/contracts";
import { AiError } from "@/lib/ai/errors";
import { assertDomainAccess } from "@/lib/ai/policy.server";
import { assessmentResult } from "@/lib/assessments/repository.server";
import { lessonSchema } from "./contracts";
import type { LessonDetails } from "./contracts";
import { camelRow } from "./catalog.server";
import { lessonTransitionSchema } from "./events-contracts";
export async function getLiveLesson(ctx: AiPolicyContext, id: string): Promise<LessonDetails> {
  if (!id || id.length > 100) throw new AiError("INVALID_INPUT", "Selecione uma aula ao vivo.");
  const { getLesson } = await import("./catalog.server");
  let lessonId = id;
  if (!z.string().uuid().safeParse(id).success) {
    const result = await ctx.supabase
      .from("academy_lessons")
      .select("id")
      .eq("room_id", id)
      .eq("kind", "live")
      .limit(2);
    if (result.error || result.data.length !== 1)
      throw new AiError("NOT_FOUND", "Aula ao vivo não encontrada.");
    lessonId = result.data[0]!.id;
  }
  const lesson = await getLesson(ctx, lessonId);
  if (lesson.kind !== "live") throw new AiError("NOT_FOUND", "Aula ao vivo não encontrada.");
  return lesson;
}
async function transition(
  ctx: AiPolicyContext,
  input: z.infer<typeof lessonTransitionSchema>,
  action: "publish" | "end_live",
): Promise<LessonDetails> {
  if (ctx.execution.mode !== "session")
    throw new AiError("FORBIDDEN", "Confirme a publicação ou o encerramento na plataforma.");
  const parsed = lessonTransitionSchema.safeParse(input);
  if (!parsed.success) throw new AiError("INVALID_INPUT", "Selecione a aula e a versão atual.");
  await assertDomainAccess(ctx, { lessonIds: [parsed.data.lessonId] }, "teach");
  const result = lessonSchema.strip().parse(
    camelRow(
      assessmentResult(
        await ctx.supabase.rpc("academy_transition_lesson", {
          p_actor: ctx.actor.userId,
          p_lesson: parsed.data.lessonId,
          p_expected: parsed.data.expectedVersion,
          p_transition: action,
        }),
      ),
    ),
  );
  await dispatchCommittedEvents(result.id, result.version);
  await assertDomainAccess(ctx, { lessonIds: [result.id] }, "teach");
  return result;
}
export const publishLesson = (
  ctx: AiPolicyContext,
  input: z.infer<typeof lessonTransitionSchema>,
) => transition(ctx, input, "publish");
export const endLiveLesson = (
  ctx: AiPolicyContext,
  input: z.infer<typeof lessonTransitionSchema>,
) => transition(ctx, input, "end_live");
export async function dispatchCommittedEvents(entityId: string, version?: number): Promise<void> {
  if (!z.string().uuid().safeParse(entityId).success) return;
  let request = supabaseAdmin
    .from("ai_domain_events")
    .select("id")
    .eq("entity_id", entityId)
    .in("status", ["pending", "dispatching"])
    .limit(5);
  if (version !== undefined) request = request.eq("entity_version", version);
  const result = await request;
  if (result.error) return; // Commit remains recoverable if the first start is unavailable.
  if (!result.data.length) return;
  const { ensureAiEventDispatch } = await import("@/lib/ai/automation.server");
  await Promise.allSettled(result.data.map((row) => ensureAiEventDispatch(row.id)));
}
