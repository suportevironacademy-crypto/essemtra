import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { apiResult } from "@/lib/ai/errors";
import {
  assessmentDraftSchema,
  generationRequestSchema,
  publishAssessmentSchema,
  attemptStartSchema,
  attemptSaveSchema,
  attemptFinishSchema,
  gradeReleaseSchema,
  teacherLibraryQuerySchema,
  teacherAttemptsQuerySchema,
  studentLibraryQuerySchema,
} from "./assessments/contracts";
import { aiScopeSchema } from "./ai/contracts";

export const saveAssessmentDraftFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(assessmentDraftSchema)
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("./ai/policy.server");
      const { saveAssessmentDraft } = await import("./assessments/repository.server");
      return saveAssessmentDraft(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data,
      );
    }),
  );
export const publishAssessmentFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(publishAssessmentSchema)
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("./ai/policy.server");
      const { publishAssessment } = await import("./assessments/repository.server");
      return publishAssessment(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data,
      );
    }),
  );
export const getTeacherAssessmentFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ id: z.string().uuid() }).strict())
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("./ai/policy.server");
      const { getTeacherAssessment } = await import("./assessments/repository.server");
      return getTeacherAssessment(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data.id,
      );
    }),
  );
export const getStudentAssessmentFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ versionId: z.string().uuid() }).strict())
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("./ai/policy.server");
      const { getStudentAssessment } = await import("./assessments/repository.server");
      return getStudentAssessment(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data.versionId,
      );
    }),
  );
export const requestAssessmentGenerationFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(generationRequestSchema)
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("./ai/policy.server");
      const { requestAssessmentGeneration } = await import("./ai/education.server");
      return requestAssessmentGeneration(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data,
      );
    }),
  );
export const startAssessmentAttemptFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(attemptStartSchema)
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("./ai/policy.server");
      const { startAttempt } = await import("./assessments/attempts.server");
      return startAttempt(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data.versionId,
      );
    }),
  );
export const getAssessmentAttemptFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ attemptId: z.string().uuid() }).strict())
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("./ai/policy.server");
      const { getAttempt } = await import("./assessments/attempts.server");
      return getAttempt(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data.attemptId,
      );
    }),
  );
export const saveAssessmentAnswersFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(attemptSaveSchema)
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("./ai/policy.server");
      const { saveAttemptAnswers } = await import("./assessments/attempts.server");
      return saveAttemptAnswers(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data,
      );
    }),
  );
export const finishAssessmentAttemptFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(attemptFinishSchema)
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("./ai/policy.server");
      const { finishAttempt } = await import("./assessments/attempts.server");
      return finishAttempt(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data,
      );
    }),
  );
export const getTeacherGradingContextFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ attemptId: z.string().uuid() }).strict())
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("./ai/policy.server");
      const { getTeacherGradingContext } = await import("./assessments/grading.server");
      return getTeacherGradingContext(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data.attemptId,
      );
    }),
  );
export const requestAttemptAnalysisFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({ attemptId: z.string().uuid(), idempotencyKey: z.string().min(8).max(120) }).strict(),
  )
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("./ai/policy.server");
      const { requestAttemptAnalysis } = await import("./ai/education.server");
      return requestAttemptAnalysis(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data.attemptId,
        data.idempotencyKey,
      );
    }),
  );
export const releaseAssessmentGradeFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(gradeReleaseSchema)
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("./ai/policy.server");
      const { releaseGrade } = await import("./assessments/grading.server");
      return releaseGrade(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data,
      );
    }),
  );
export const getReleasedResultFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ attemptId: z.string().uuid() }).strict())
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("./ai/policy.server");
      const { getReleasedResult } = await import("./assessments/grading.server");
      return getReleasedResult(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data.attemptId,
      );
    }),
  );
export const listTeacherAssessmentsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(teacherLibraryQuerySchema)
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("./ai/policy.server");
      const { listTeacherAssessments } = await import("./assessments/repository.server");
      return listTeacherAssessments(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data,
      );
    }),
  );
export const getTeacherAssessmentAttemptsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(teacherAttemptsQuerySchema)
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("./ai/policy.server");
      const { getTeacherAssessmentAttempts } = await import("./assessments/repository.server");
      return getTeacherAssessmentAttempts(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data,
      );
    }),
  );
export const getGenerationSourcesFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(aiScopeSchema)
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("./ai/policy.server");
      const { getGenerationSources } = await import("./ai/education.server");
      return getGenerationSources(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data,
      );
    }),
  );
export const getTeacherPublicationFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ draftId: z.string().uuid() }).strict())
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("./ai/policy.server");
      const { getTeacherPublication } = await import("./assessments/repository.server");
      return getTeacherPublication(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data.draftId,
      );
    }),
  );

export const listStudentAssessmentsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(studentLibraryQuerySchema)
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("./ai/policy.server");
      const { listStudentAssessments } = await import("./assessments/repository.server");
      return listStudentAssessments(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data,
      );
    }),
  );
