import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Json } from "@/integrations/supabase/types";
import type { AiPolicyContext } from "@/lib/ai/contracts";
import { aiErrorCodeSchema } from "@/lib/ai/contracts";
import { AiError } from "@/lib/ai/errors";
import { assertDomainAccess } from "@/lib/ai/policy.server";
import {
  assessmentDraftSchema,
  publishAssessmentSchema,
  publishedVersionSchema,
  teacherLibraryQuerySchema,
  teacherLibrarySchema,
  teacherAttemptsPageSchema,
  teacherAttemptsQuerySchema,
  studentLibraryQuerySchema,
  studentLibrarySchema,
} from "./contracts";
import type { AssessmentDraft, Audience, PublishedVersion, PublicAssessment } from "./contracts";
export function assessmentResult<T>({
  data,
  error,
}: {
  data: T | null;
  error: { message: string } | null;
}): T {
  if (error) {
    const code = aiErrorCodeSchema.safeParse(error.message);
    throw new AiError(
      code.success ? code.data : "PROVIDER_UNAVAILABLE",
      code.data === "CONFLICT"
        ? "A avaliação mudou. Recarregue para preservar as alterações confirmadas."
        : code.data === "FORBIDDEN"
          ? "Esta avaliação está indisponível para sua conta."
          : "Não foi possível concluir a operação da avaliação.",
    );
  }
  if (data === null) throw new AiError("NOT_FOUND", "Avaliação não encontrada.");
  return data;
}
export async function saveAssessmentDraft(
  ctx: AiPolicyContext,
  input: AssessmentDraft,
): Promise<AssessmentDraft> {
  const parsed = assessmentDraftSchema.safeParse(input);
  if (!parsed.success)
    throw new AiError("INVALID_INPUT", "Confira questões, fontes, pontos e regras.");
  const draft = parsed.data;
  await assertDomainAccess(
    ctx,
    {
      courseId: draft.courseId,
      ...(draft.classId ? { classId: draft.classId } : {}),
      lessonIds: draft.lessonIds,
    },
    "teach",
  );
  return assessmentDraftSchema.parse(
    assessmentResult(
      await supabaseAdmin.rpc("assessment_save_draft", {
        p_actor: ctx.actor.userId,
        p_doc: draft as Json,
      }),
    ),
  );
}
export async function publishAssessment(
  ctx: AiPolicyContext,
  input: { draftId: string; expectedRevision: number; audience: Audience },
): Promise<PublishedVersion> {
  if (ctx.execution.mode !== "session")
    throw new AiError("FORBIDDEN", "A publicação exige revisão e ação do professor.");
  const parsed = publishAssessmentSchema.safeParse(input);
  if (!parsed.success)
    throw new AiError("INVALID_INPUT", "Confira os destinatários e as datas da publicação.");
  return publishedVersionSchema.parse(
    assessmentResult(
      await supabaseAdmin.rpc("assessment_publish", {
        p_actor: ctx.actor.userId,
        p_draft: parsed.data.draftId,
        p_expected: parsed.data.expectedRevision,
        p_audience: parsed.data.audience as Json,
      }),
    ),
  );
}
export async function getTeacherAssessment(
  ctx: AiPolicyContext,
  id: string,
): Promise<AssessmentDraft> {
  if (!z.string().uuid().safeParse(id).success)
    throw new AiError("INVALID_INPUT", "Avaliação inválida.");
  return assessmentDraftSchema.parse(
    assessmentResult(
      await supabaseAdmin.rpc("assessment_teacher_draft", { p_actor: ctx.actor.userId, p_id: id }),
    ),
  );
}
export async function getStudentAssessment(
  ctx: AiPolicyContext,
  versionId: string,
): Promise<PublicAssessment> {
  if (!z.string().uuid().safeParse(versionId).success)
    throw new AiError("INVALID_INPUT", "Versão inválida.");
  return publishedVersionSchema.parse(
    assessmentResult(
      await supabaseAdmin.rpc("assessment_public_version", {
        p_actor: ctx.actor.userId,
        p_id: versionId,
      }),
    ),
  );
}
export async function listTeacherAssessments(
  ctx: AiPolicyContext,
  query: z.input<typeof teacherLibraryQuerySchema>,
) {
  const parsed = teacherLibraryQuerySchema.safeParse(query);
  if (!parsed.success) throw new AiError("INVALID_INPUT", "Filtro de avaliações inválido.");
  const data = parsed.data;
  return teacherLibrarySchema.parse(
    assessmentResult(
      await supabaseAdmin.rpc("assessment_teacher_library", {
        p_actor: ctx.actor.userId,
        p_course: data.courseId!,
        p_lesson: data.lessonId!,
        p_cursor: data.cursor!,
        p_limit: data.limit,
      }),
    ),
  );
}
export async function getTeacherAssessmentAttempts(
  ctx: AiPolicyContext,
  query: z.input<typeof teacherAttemptsQuerySchema>,
) {
  const parsed = teacherAttemptsQuerySchema.safeParse(query);
  if (!parsed.success)
    throw new AiError("INVALID_INPUT", "Selecione uma versão publicada da avaliação.");
  return teacherAttemptsPageSchema.parse(
    assessmentResult(
      await supabaseAdmin.rpc("assessment_teacher_attempts", {
        p_actor: ctx.actor.userId,
        p_version: parsed.data.versionId,
        p_cursor: parsed.data.cursor!,
        p_limit: parsed.data.limit,
      }),
    ),
  );
}
export async function getTeacherPublication(
  ctx: AiPolicyContext,
  draftId: string,
): Promise<PublishedVersion | null> {
  if (!z.string().uuid().safeParse(draftId).success)
    throw new AiError("INVALID_INPUT", "Avaliação inválida.");
  const result = await supabaseAdmin.rpc("assessment_teacher_publication", {
    p_actor: ctx.actor.userId,
    p_draft: draftId,
  });
  if (result.error) assessmentResult(result);
  return result.data === null ? null : publishedVersionSchema.parse(result.data);
}

export async function listStudentAssessments(
  ctx: AiPolicyContext,
  query: z.input<typeof studentLibraryQuerySchema>,
) {
  const parsed = studentLibraryQuerySchema.safeParse(query);
  if (!parsed.success) throw new AiError("INVALID_INPUT", "Filtro de atividades inválido.");
  const q = parsed.data;
  return studentLibrarySchema.parse(
    assessmentResult(
      await supabaseAdmin.rpc("assessment_student_library", {
        p_actor: ctx.actor.userId,
        p_course: q.courseId!,
        p_lesson: q.lessonId!,
        p_version: q.versionId!,
        p_cursor: q.cursor!,
        p_limit: q.limit,
      }),
    ),
  );
}
