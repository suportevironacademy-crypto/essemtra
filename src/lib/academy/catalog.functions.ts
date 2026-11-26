import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { catalogCommandSchema } from "./contracts";
import { apiResult } from "@/lib/ai/errors";
import { lessonTransitionSchema } from "./events-contracts";
export const getAcademyOverviewFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("@/lib/ai/policy.server");
      const { getAcademyOverview } = await import("./admin.server");
      return getAcademyOverview({
        actor: await actorFromContext(context),
        supabase: context.supabase,
        execution: { mode: "session" },
      });
    }),
  );

export const publishLessonFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(lessonTransitionSchema)
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("@/lib/ai/policy.server");
      const { publishLesson } = await import("./events.server");
      return publishLesson(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data,
      );
    }),
  );
export const endLiveLessonFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(lessonTransitionSchema)
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("@/lib/ai/policy.server");
      const { endLiveLesson } = await import("./events.server");
      return endLiveLesson(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data,
      );
    }),
  );
export const getLiveLessonFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ id: z.string().min(1).max(100) }).strict())
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("@/lib/ai/policy.server");
      const { getLiveLesson } = await import("./events.server");
      return getLiveLesson(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data.id,
      );
    }),
  );

export const getCatalogFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(
    z
      .object({
        courseId: z.string().uuid().optional(),
        slug: z
          .string()
          .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
          .max(100)
          .optional(),
        cursor: z.string().uuid().optional(),
        limit: z.number().int().min(1).max(100).default(20),
      })
      .strict()
      .refine(
        (value) => !value.slug || (!value.courseId && !value.cursor),
        "Selecione apenas um curso.",
      ),
  )
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("@/lib/ai/policy.server");
      const { getCatalog, getCatalogBySlug } = await import("./catalog.server");
      const ctx = {
        actor: await actorFromContext(context),
        supabase: context.supabase,
        execution: { mode: "session" as const },
      };
      if (data.slug) return getCatalogBySlug(ctx, data.slug);
      return getCatalog(ctx, {
        limit: data.limit,
        ...(data.courseId ? { courseId: data.courseId } : {}),
        ...(data.cursor ? { cursor: data.cursor } : {}),
      });
    }),
  );
export const getLessonFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ lessonId: z.string().uuid() }).strict())
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("@/lib/ai/policy.server");
      const { getLesson } = await import("./catalog.server");
      return getLesson(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data.lessonId,
      );
    }),
  );
export const saveCatalogEntityFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(catalogCommandSchema)
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("@/lib/ai/policy.server");
      const { saveCatalogEntity } = await import("./catalog.server");
      return saveCatalogEntity(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data,
      );
    }),
  );
export const completeLessonFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({ lessonId: z.string().uuid(), version: z.number().int().positive() }).strict(),
  )
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("@/lib/ai/policy.server");
      const { completeLesson } = await import("./catalog.server");
      return completeLesson(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data.lessonId,
        data.version,
      );
    }),
  );
export const getAcademyPeopleFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ role: z.enum(["aluno", "professor"]) }).strict())
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("@/lib/ai/policy.server");
      const { getAcademyPeople } = await import("./catalog.server");
      return getAcademyPeople(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data.role,
      );
    }),
  );
export const setTeacherRoleFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ userId: z.string().uuid(), enabled: z.boolean() }).strict())
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("@/lib/ai/policy.server");
      const { setTeacherRole } = await import("./catalog.server");
      await setTeacherRole(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data,
      );
      return { saved: true };
    }),
  );
export const getCourseRosterFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(
    z
      .object({
        courseId: z.string().uuid(),
        studentId: z.string().uuid().optional(),
        cursor: z.string().uuid().optional(),
        limit: z.number().int().min(1).max(100).default(50),
      })
      .strict(),
  )
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("@/lib/ai/policy.server");
      const { getCourseRoster } = await import("./catalog.server");
      return getCourseRoster(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        {
          courseId: data.courseId,
          limit: data.limit,
          ...(data.studentId ? { studentId: data.studentId } : {}),
          ...(data.cursor ? { cursor: data.cursor } : {}),
        },
      );
    }),
  );
