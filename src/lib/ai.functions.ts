import { contentIndexRequestSchema, searchLessonsSchema } from "./ai/retrieval-contracts";
import { materialUploadSchema } from "./academy/contracts";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  aiConfigPatchSchema,
  diagnosticJobRequestSchema,
  providerIdSchema,
  usageFilterSchema,
} from "./ai/contracts";
import { apiResult } from "./ai/errors";
import { activityInputSchema } from "./ai/activity-contracts";

export const listAiActivityFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(activityInputSchema)
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("./ai/policy.server");
      const { listAiActivity } = await import("./ai/notifications.server");
      return listAiActivity(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        { limit: data.limit, ...(data.cursor ? { cursor: data.cursor } : {}) },
      );
    }),
  );
export const markAiNotificationReadFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ id: z.string().uuid() }).strict())
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("./ai/policy.server");
      const { markAiNotificationRead } = await import("./ai/notifications.server");
      await markAiNotificationRead(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data.id,
      );
      return null;
    }),
  );

export const enqueueAiJobFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(diagnosticJobRequestSchema)
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("./ai/policy.server");
      const { enqueueAiJob } = await import("./ai/jobs.server");
      return enqueueAiJob(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data,
      );
    }),
  );
export const getAiJobFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ id: z.string().uuid() }).strict())
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("./ai/policy.server");
      const { getAiJob } = await import("./ai/jobs.server");
      return getAiJob(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data.id,
      );
    }),
  );
export const retryAiJobFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ id: z.string().uuid() }).strict())
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("./ai/policy.server");
      const { reconcileAiJob } = await import("./ai/jobs.server");
      return reconcileAiJob(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data.id,
      );
    }),
  );

export const getAiConfigFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("./ai/policy.server");
      const { getAiConfig } = await import("./ai/config.server");
      return getAiConfig({
        actor: await actorFromContext(context),
        supabase: context.supabase,
        execution: { mode: "session" },
      });
    }),
  );
export const saveAiConfigFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({ expectedVersion: z.number().int().positive(), patch: aiConfigPatchSchema }).strict(),
  )
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("./ai/policy.server");
      const { saveAiConfig } = await import("./ai/config.server");
      return saveAiConfig(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data,
      );
    }),
  );
export const replaceProviderSecretFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({ provider: providerIdSchema, secret: z.string().trim().min(12).max(4096) }).strict(),
  )
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("./ai/policy.server");
      const { replaceProviderSecret } = await import("./ai/config.server");
      return replaceProviderSecret(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data,
      );
    }),
  );
export const removeProviderSecretFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ provider: providerIdSchema }).strict())
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("./ai/policy.server");
      const { removeProviderSecret } = await import("./ai/config.server");
      return removeProviderSecret(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data.provider,
      );
    }),
  );
export const getAiMetricsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(usageFilterSchema)
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("./ai/policy.server");
      const { getAiMetrics } = await import("./ai/usage.server");
      return getAiMetrics(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data,
      );
    }),
  );
export const getAiAdminCapabilitiesFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) =>
    apiResult(async () => {
      const { actorFromContext, assertDomainAccess } = await import("./ai/policy.server");
      const ctx = {
        actor: await actorFromContext(context),
        supabase: context.supabase,
        execution: { mode: "session" as const },
      };
      await assertDomainAccess(ctx, { lessonIds: [] }, "admin");
      const { loadInternalAiConfig } = await import("./ai/config.server");
      return { vaultAvailable: (await loadInternalAiConfig()).vaultAvailable };
    }),
  );
export const listAiModelsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({ provider: providerIdSchema, configVersion: z.number().int().positive() }).strict(),
  )
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext, assertDomainAccess } = await import("./ai/policy.server");
      const ctx = {
        actor: await actorFromContext(context),
        supabase: context.supabase,
        execution: { mode: "session" as const },
      };
      await assertDomainAccess(ctx, { lessonIds: [] }, "admin");
      const { listProviderModels } = await import("./ai/providers.server");
      const models = await listProviderModels(data.provider, data.configVersion);
      await assertDomainAccess(ctx, { lessonIds: [] }, "admin");
      return models;
    }),
  );
export const setAiModelPriceFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z
      .object({
        provider: providerIdSchema,
        model: z.string().min(1).max(200),
        currency: z.string().regex(/^[A-Z]{3}$/),
        inputMicrosPerMillion: z.number().int().nonnegative().safe(),
        outputMicrosPerMillion: z.number().int().nonnegative().safe(),
        source: z.literal("manual"),
      })
      .strict(),
  )
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("./ai/policy.server");
      const { setAiModelPrice } = await import("./ai/usage.server");
      return setAiModelPrice(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data,
      );
    }),
  );
export const getAiOverviewFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ from: z.string().datetime(), to: z.string().datetime() }).strict())
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext, assertDomainAccess } = await import("./ai/policy.server");
      const ctx = {
        actor: await actorFromContext(context),
        supabase: context.supabase,
        execution: { mode: "session" as const },
      };
      await assertDomainAccess(ctx, { lessonIds: [] }, "admin");
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { AiError } = await import("./ai/errors");
      if (Date.parse(data.from) >= Date.parse(data.to))
        throw new AiError("INVALID_INPUT", "Período inválido.");
      const count = async (operations: string[]) => {
        const result = await supabaseAdmin
          .from("ai_jobs")
          .select("id", { count: "exact", head: true })
          .eq("status", "succeeded")
          .in("operation", operations)
          .gte("created_at", data.from)
          .lt("created_at", data.to);
        if (result.error || result.count === null)
          throw new AiError("WORKER_UNAVAILABLE", "Não foi possível consultar a atividade.");
        return result.count;
      };
      const [exams, exercises, analyses, support] = await Promise.all([
        count(["generate_exam"]),
        count(["generate_exercise"]),
        count(["analyze_attempt", "analyze_answers"]),
        count(["support_chat"]),
      ]);
      await assertDomainAccess(ctx, { lessonIds: [] }, "admin");
      return { exams, exercises, analyses, support };
    }),
  );

export const createMaterialUploadFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(materialUploadSchema)
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("./ai/policy.server");
      const { createMaterialUpload } = await import("./ai/materials.server");
      return createMaterialUpload(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data,
      );
    }),
  );
export const requestMaterialExtractionFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ materialId: z.string().uuid() }).strict())
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("./ai/policy.server");
      const { requestMaterialExtraction } = await import("./ai/materials.server");
      return requestMaterialExtraction(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data.materialId,
      );
    }),
  );
export const getMaterialDownloadFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ materialId: z.string().uuid() }).strict())
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("./ai/policy.server");
      const { getMaterialDownload } = await import("./ai/materials.server");
      return getMaterialDownload(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data.materialId,
      );
    }),
  );
export const getMaterialStatusFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ materialId: z.string().uuid() }).strict())
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("./ai/policy.server");
      const { getMaterialStatus } = await import("./ai/materials.server");
      return getMaterialStatus(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data.materialId,
      );
    }),
  );
export const removeMaterialFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ materialId: z.string().uuid() }).strict())
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("./ai/policy.server");
      const { removeMaterial } = await import("./ai/materials.server");
      await removeMaterial(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data.materialId,
      );
      return null;
    }),
  );
export const requestContentIndexFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(contentIndexRequestSchema)
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("./ai/policy.server");
      const { requestContentIndex } = await import("./ai/retrieval.server");
      return requestContentIndex(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data,
      );
    }),
  );
export const searchLessonsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(searchLessonsSchema)
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("./ai/policy.server");
      const { searchLessons } = await import("./ai/retrieval.server");
      return searchLessons(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data,
      );
    }),
  );
export const searchMaterialsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(searchLessonsSchema)
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("./ai/policy.server");
      const { searchMaterials } = await import("./ai/retrieval.server");
      return searchMaterials(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data,
      );
    }),
  );
export const getContentIndexStatusFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ courseId: z.string().uuid() }).strict())
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("./ai/policy.server");
      const { getContentIndexStatus } = await import("./ai/retrieval.server");
      return getContentIndexStatus(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data.courseId,
      );
    }),
  );
export const reconcileAiJobFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ id: z.string().uuid() }).strict())
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("./ai/policy.server");
      const { reconcileAiJob } = await import("./ai/jobs.server");
      return reconcileAiJob(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data.id,
      );
    }),
  );
export const recoverPendingAiEventsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z
      .object({
        courseId: z.string().uuid().optional(),
        limit: z.number().int().min(1).max(50).default(20),
      })
      .strict(),
  )
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("./ai/policy.server");
      const { recoverPendingAiEvents } = await import("./ai/automation.server");
      return recoverPendingAiEvents(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        { limit: data.limit, ...(data.courseId ? { courseId: data.courseId } : {}) },
      );
    }),
  );
