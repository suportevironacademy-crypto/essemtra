import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

export const roleSchema = z.enum(["aluno", "professor", "admin"]);
export type Role = z.infer<typeof roleSchema>;
export type Actor = { userId: string; roles: Role[] };
export const aiScopeSchema = z
  .object({
    courseId: z.string().uuid().optional(),
    classId: z.string().uuid().optional(),
    lessonIds: z.array(z.string().uuid()).max(60),
  })
  .strict();
export type AiScope = z.infer<typeof aiScopeSchema>;
export const aiToolNames = [
  "search_lessons",
  "search_materials",
  "generate_exercise",
  "generate_exam",
  "analyze_attempt",
  "analyze_answers",
  "recommend_content",
  "read_student_context",
  "read_progress",
  "read_grades",
  "read_plan",
  "support_chat",
  "create_ticket",
  "create_review",
] as const;
export const aiOperationSchema = z.enum([
  ...aiToolNames,
  "test_connection",
  "extract_material",
  "index_content",
]);
export type AiToolName = (typeof aiToolNames)[number];
export type AiOperation = z.infer<typeof aiOperationSchema>;
export type AiJobStatus = "queued" | "running" | "retrying" | "succeeded" | "failed" | "cancelled";
export const aiErrorCodeSchema = z.enum([
  "UNAUTHORIZED",
  "FORBIDDEN",
  "AI_DISABLED",
  "TOOL_DISABLED",
  "INSUFFICIENT_CONTENT",
  "MODEL_UNSUPPORTED",
  "LIMIT_REACHED",
  "PROVIDER_UNAVAILABLE",
  "INVALID_INPUT",
  "INVALID_OUTPUT",
  "CONFLICT",
  "NOT_FOUND",
  "WORKER_UNAVAILABLE",
  "CONTENT_NOT_READY",
  "INDEX_NOT_READY",
  "ATTEMPT_EXPIRED",
]);
export type AiErrorCode = z.infer<typeof aiErrorCodeSchema>;
export type ApiResult<T> =
  { ok: true; data: T } | { ok: false; code: AiErrorCode; message: string };
export const aiRequestSchema = z
  .object({
    operation: aiOperationSchema,
    scope: aiScopeSchema,
    payload: z.unknown(),
    idempotencyKey: z.string().min(8).max(120),
  })
  .strict();
export type AiRequest = z.infer<typeof aiRequestSchema>;
// Domain endpoints derive private payloads (source snapshots, recipients, etc.).
export const diagnosticJobRequestSchema = aiRequestSchema.refine(
  (value) => value.operation === "test_connection",
  "Use a operação autenticada do domínio para criar esta tarefa.",
);
export const aiJobSchema = z
  .object({
    id: z.string().uuid(),
    actorId: z.string().uuid(),
    operation: aiOperationSchema,
    scope: aiScopeSchema,
    status: z.enum(["queued", "running", "retrying", "succeeded", "failed", "cancelled"]),
    configVersion: z.number().int().positive(),
    progress: z.number().int().min(0).max(100),
    attemptCount: z.number().int().min(0).max(3),
    resultRef: z.string().nullable(),
    runId: z.string().nullable(),
    errorCode: aiErrorCodeSchema.nullable(),
    createdAt: z.string(),
    finishedAt: z.string().nullable(),
  })
  .strict();
export type AiJob = z.infer<typeof aiJobSchema>;
export type AiPolicyContext = {
  actor: Actor;
  supabase: SupabaseClient<Database>;
  execution: { mode: "session" } | { mode: "worker"; jobId: string; token?: string };
};

export const providerIdSchema = z.enum(["lovable", "vercel", "openai"]);
export type ProviderId = z.infer<typeof providerIdSchema>;
const modelSelectionSchema = z
  .object({ provider: providerIdSchema, model: z.string().trim().max(200) })
  .strict();
export const aiLimitsSchema = z
  .object({
    globalDailyRequests: z.number().int().min(0).max(1000000),
    userDailyRequests: z.number().int().min(0).max(100000),
    requestsPerMinute: z.number().int().min(0).max(10000),
    maxConcurrent: z.number().int().min(0).max(1000),
    maxInputTokens: z.number().int().min(0).max(1000000),
    maxOutputTokens: z.number().int().min(0).max(100000),
    dailyBudgetMicros: z.number().int().nonnegative().safe().nullable(),
    currency: z.string().regex(/^[A-Z]{3}$/),
    maxToolSteps: z.number().int().min(1).max(5),
  })
  .strict();
export const aiBehaviorSchema = z
  .object({
    instructions: z.string().max(20000),
    tone: z.string().max(100),
    formality: z.string().max(100),
    depth: z.string().max(100),
    language: z.string().min(2).max(35),
    allowedTopics: z.array(z.string().max(200)).max(100),
    prohibitedTopics: z.array(z.string().max(200)).max(100),
    additionalRules: z.string().max(10000),
  })
  .strict();
export type AiBehavior = z.infer<typeof aiBehaviorSchema>;
const permissionFields = Object.fromEntries(aiToolNames.map((name) => [name, z.boolean()])) as {
  [K in AiToolName]: z.ZodBoolean;
};
export const aiPermissionsSchema = z.object(permissionFields).strict();
export const aiAutomationsSchema = z
  .object({
    onLessonPublished: z.boolean(),
    onLiveEnded: z.boolean(),
    onAttemptSubmitted: z.boolean(),
  })
  .strict();
export const aiConfigPatchSchema = z
  .object({
    enabled: z.boolean().optional(),
    generation: modelSelectionSchema.optional(),
    embeddings: modelSelectionSchema
      .extend({ dimension: z.number().int().min(0).max(65536) })
      .optional(),
    limits: aiLimitsSchema.optional(),
    behavior: aiBehaviorSchema.optional(),
    permissions: aiPermissionsSchema.optional(),
    automations: aiAutomationsSchema.optional(),
    autonomy: z.enum(["manual", "drafts"]).optional(),
    temperature: z.number().min(0).max(2).nullable().optional(),
  })
  .strict();
export type AiConfigPatch = z.infer<typeof aiConfigPatchSchema>;
export const connectionResultSchema = z
  .object({
    status: z.enum(["untested", "ok", "error"]),
    testedAt: z.string().nullable(),
    configVersion: z.number().int().positive(),
    errorCode: z.string().nullable(),
    structuredOutput: z.boolean(),
    tools: z.boolean(),
    embeddings: z.boolean(),
    temperature: z.boolean(),
  })
  .strict();
export type ConnectionResult = z.infer<typeof connectionResultSchema>;
export const publicAiConfigSchema = z
  .object({
    version: z.number().int().positive(),
    enabled: z.boolean(),
    generation: modelSelectionSchema.extend({ secretConfigured: z.boolean() }),
    embeddings: modelSelectionSchema.extend({
      dimension: z.number().int().min(0).max(65536),
      secretConfigured: z.boolean(),
    }),
    limits: aiLimitsSchema,
    behavior: aiBehaviorSchema,
    permissions: aiPermissionsSchema,
    automations: aiAutomationsSchema,
    autonomy: z.enum(["manual", "drafts"]),
    temperature: z.number().min(0).max(2).nullable(),
    connection: connectionResultSchema,
  })
  .strict();
export type PublicAiConfig = z.infer<typeof publicAiConfigSchema>;
export const defaultAiConfig: PublicAiConfig = {
  version: 1,
  enabled: false,
  generation: { provider: "lovable", model: "", secretConfigured: false },
  embeddings: { provider: "openai", model: "", dimension: 0, secretConfigured: false },
  limits: {
    globalDailyRequests: 0,
    userDailyRequests: 0,
    requestsPerMinute: 0,
    maxConcurrent: 0,
    maxInputTokens: 0,
    maxOutputTokens: 0,
    dailyBudgetMicros: null,
    currency: "USD",
    maxToolSteps: 1,
  },
  behavior: {
    instructions: "",
    tone: "acolhedor",
    formality: "profissional",
    depth: "equilibrada",
    language: "pt-BR",
    allowedTopics: [],
    prohibitedTopics: [],
    additionalRules: "",
  },
  permissions: Object.fromEntries(aiToolNames.map((name) => [name, false])) as Record<
    AiToolName,
    boolean
  >,
  automations: { onLessonPublished: false, onLiveEnded: false, onAttemptSubmitted: false },
  autonomy: "manual",
  temperature: null,
  connection: {
    status: "untested",
    testedAt: null,
    configVersion: 1,
    errorCode: null,
    structuredOutput: false,
    tools: false,
    embeddings: false,
    temperature: false,
  },
};

export const usageRequestSchema = z
  .object({
    requestId: z.string().min(8).max(200),
    operation: aiOperationSchema,
    scope: aiScopeSchema,
    provider: providerIdSchema,
    model: z.string().min(1).max(200),
    configVersion: z.number().int().positive(),
    estimatedInputTokens: z.number().int().positive().max(1000000),
    maxOutputTokens: z.number().int().min(0).max(100000),
    reservedCostMicros: z.number().int().nonnegative().safe().nullable().optional(),
    contentIndexId: z.string().uuid().optional(),
  })
  .strict();
export type UsageRequest = z.infer<typeof usageRequestSchema>;
export const usageReservationSchema = z
  .object({
    id: z.string().uuid(),
    requestId: z.string(),
    actorId: z.string().uuid(),
    status: z.enum(["reserved", "running", "settled", "released"]),
    reservedCostMicros: z.number().int().safe().nullable(),
    estimatedCostMicros: z.number().int().safe().nullable(),
    currency: z.string(),
    createdAt: z.string(),
  })
  .strict();
export type UsageReservation = z.infer<typeof usageReservationSchema>;
export const usageAmountsSchema = z
  .object({
    inputTokens: z.number().int().nonnegative().safe().nullable(),
    outputTokens: z.number().int().nonnegative().safe().nullable(),
    costMicros: z.number().int().nonnegative().safe().nullable(),
  })
  .strict();
export type UsageAmounts = z.infer<typeof usageAmountsSchema>;
export type ActualUsage = UsageAmounts & {
  durationMs?: number;
  status?: "succeeded" | "failed";
  errorCode?: AiErrorCode | null;
};
export type StructuredCall<T> = {
  requestId: string;
  operation: AiOperation;
  scope: AiScope;
  configVersion: number;
  prompt: string;
  schema: z.ZodType<T>;
};
export const usageFilterSchema = z
  .object({
    from: z.string().datetime({ offset: true }),
    to: z.string().datetime({ offset: true }),
    operation: aiOperationSchema.optional(),
    courseId: z.string().uuid().optional(),
    actorId: z.string().uuid().optional(),
    requestId: z.string().max(200).optional(),
    limit: z.number().int().min(1).max(100).default(50),
  })
  .strict();
export type UsageFilter = z.input<typeof usageFilterSchema>;
export type AiUsageEvent = {
  id: string;
  requestId: string;
  actorId: string;
  operation: AiOperation;
  courseId: string | null;
  provider: ProviderId;
  model: string;
  status: "succeeded" | "failed";
  inputTokens: number | null;
  outputTokens: number | null;
  costMicros: number | null;
  estimatedCostMicros: number | null;
  currency: string;
  durationMs: number;
  errorCode: AiErrorCode | null;
  createdAt: string;
};
export type AiMetrics = {
  requestCount: number;
  successCount: number;
  failureCount: number;
  activeCount: number;
  inputTokens: number | null;
  outputTokens: number | null;
  costMicros: number | null;
  estimatedCostMicros: number | null;
  unknownUsageCount: number;
  currencies: { currency: string; costMicros: number | null; estimatedCostMicros: number | null }[];
  events: AiUsageEvent[];
};
export type ModelPriceInput = {
  provider: ProviderId;
  model: string;
  currency: string;
  inputMicrosPerMillion: number;
  outputMicrosPerMillion: number;
  source: "manual" | "provider_catalog";
};
