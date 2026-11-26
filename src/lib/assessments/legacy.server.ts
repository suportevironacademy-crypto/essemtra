import { z } from "zod";
import type { AiAssessment } from "@/components/vyron/assessment-model";
import type { Json } from "@/integrations/supabase/types";
import type { AiErrorCode, AiPolicyContext } from "@/lib/ai/contracts";
import { AiError } from "@/lib/ai/errors";
import { actorFromContext } from "@/lib/ai/policy.server";
import { legacyAttemptSchema, publicAssessmentSchema } from "./public-view";
import type { LegacyAttemptRow, PublicAssessment } from "./public-view";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { legacyAttemptWriteSchema } from "./contracts";

const legacySchema = z
  .object({
    id: z.string().min(1).max(100),
    lang: z.string().max(100),
    level: z.string().max(100),
    theme: z.string().max(300),
    type: z.string().max(100),
    title: z.string().max(300).optional(),
    instructions: z.string().max(20000).optional(),
    kind: z.string().max(100).optional(),
    professor: z.string().max(300).optional(),
    difficulty: z.string().max(100).optional(),
    createdAt: z.number().finite(),
    published: z.boolean(),
    courseId: z.string().uuid().nullable().optional(),
    classId: z.string().uuid().nullable().optional(),
    lessonIds: z.array(z.string().uuid()).max(60).optional(),
    questions: z
      .array(
        z
          .object({
            id: z.string().min(1).max(100).optional(),
            q: z.string().min(1).max(10000),
            options: z.array(z.string().min(1).max(2000)).max(8),
            answer: z.string().max(20000),
            points: z.number().positive().max(10000).optional(),
          })
          .passthrough(),
      )
      .max(60),
    publication: z
      .object({
        audience: z.enum(["class", "students"]),
        studentIds: z.array(z.string().uuid()).max(1000),
        classLang: z.string(),
        classLevel: z.string(),
        availableAt: z.string().datetime({ offset: true }),
        dueAt: z.string().datetime({ offset: true }),
        duration: z.number().int().min(1).max(240),
        attempts: z.number().int().min(1).max(100),
        showGrade: z.boolean(),
      })
      .optional(),
  })
  .passthrough();

function readResult<T>(result: { data: T | null; error: { message: string } | null }): T {
  if (result.error) {
    const known = [
      "UNAUTHORIZED",
      "FORBIDDEN",
      "CONFLICT",
      "INVALID_INPUT",
      "LIMIT_REACHED",
      "ATTEMPT_EXPIRED",
    ] as const;
    const code: AiErrorCode =
      known.find((code) => code === result.error!.message) ?? "PROVIDER_UNAVAILABLE";
    throw new AiError(
      code,
      code === "CONFLICT"
        ? "A avaliação mudou ou esta tentativa já foi finalizada. Recarregue a página."
        : code === "ATTEMPT_EXPIRED"
          ? "O prazo desta avaliação foi encerrado."
          : code === "FORBIDDEN"
            ? "Avaliação indisponível para esta conta."
            : "Não foi possível salvar a avaliação. Confira os dados e tente novamente.",
    );
  }
  if (result.data === null) throw new AiError("NOT_FOUND", "Avaliação não encontrada.");
  return result.data;
}
async function actor(ctx: AiPolicyContext) {
  return actorFromContext({ userId: ctx.actor.userId, supabase: ctx.supabase });
}

export async function saveLegacyAssessment(
  ctx: AiPolicyContext,
  doc: AiAssessment,
): Promise<{ id: string; versionId: string | null }> {
  const parsed = legacySchema.safeParse(doc);
  if (!parsed.success)
    throw new AiError(
      "INVALID_INPUT",
      "Confira as questões, as datas e os destinatários por conta.",
    );
  if (parsed.data.published && (!parsed.data.courseId || !parsed.data.publication))
    throw new AiError(
      "INVALID_INPUT",
      "Selecione um curso e destinatários cadastrados antes de publicar.",
    );
  const identity = await actor(ctx);
  const result = readResult(
    await supabaseAdmin.rpc("academy_save_legacy", {
      p_actor: identity.userId,
      p_doc: parsed.data as Json,
    }),
  );
  return z.object({ id: z.string(), versionId: z.string().uuid().nullable() }).parse(result);
}
export async function getStudentAssessments(ctx: AiPolicyContext): Promise<PublicAssessment[]> {
  const identity = await actor(ctx);
  return z
    .array(publicAssessmentSchema)
    .parse(
      readResult(
        await ctx.supabase.rpc("academy_student_assessments", { p_actor: identity.userId }),
      ),
    );
}
export async function getLegacyAttempts(ctx: AiPolicyContext): Promise<LegacyAttemptRow[]> {
  const identity = await actor(ctx);
  return z
    .array(legacyAttemptSchema)
    .parse(
      readResult(await ctx.supabase.rpc("academy_legacy_attempts", { p_actor: identity.userId })),
    );
}
export async function saveLegacyAttempt(
  ctx: AiPolicyContext,
  input: z.infer<typeof legacyAttemptWriteSchema>,
): Promise<LegacyAttemptRow> {
  const data = legacyAttemptWriteSchema.safeParse(input);
  if (!data.success) throw new AiError("INVALID_INPUT", "Respostas inválidas.");
  const identity = await actor(ctx);
  return legacyAttemptSchema.parse(
    readResult(
      await supabaseAdmin.rpc("academy_write_legacy_attempt", {
        p_actor: identity.userId,
        p_assessment: data.data.assessmentId,
        p_attempt: data.data.attemptId!,
        p_responses: data.data.responses,
        p_finish: data.data.finish,
      }),
    ),
  );
}
export async function reviewLegacyAttempt(
  ctx: AiPolicyContext,
  input: { assessmentId: string; studentKey: string; seq: number; score: number; feedback: string },
): Promise<LegacyAttemptRow> {
  const identity = await actor(ctx);
  if (!z.string().uuid().safeParse(input.studentKey).success)
    throw new AiError("INVALID_INPUT", "A tentativa não possui uma conta associada.");
  return legacyAttemptSchema.parse(
    readResult(
      await ctx.supabase.rpc("academy_review_legacy_attempt", {
        p_actor: identity.userId,
        p_assessment: input.assessmentId,
        p_student: input.studentKey,
        p_seq: input.seq,
        p_score: input.score,
        p_feedback: input.feedback,
      }),
    ),
  );
}
export async function removeLegacyAssessment(ctx: AiPolicyContext, id: string): Promise<void> {
  const identity = await actor(ctx);
  const result = await supabaseAdmin.rpc("academy_remove_legacy", {
    p_actor: identity.userId,
    p_assessment: id,
  });
  if (result.error) readResult(result);
}
