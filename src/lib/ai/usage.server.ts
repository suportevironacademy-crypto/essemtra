import { z } from "zod";
import { embed, generateText, NoObjectGeneratedError, Output, zodSchema } from "ai";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Json } from "@/integrations/supabase/types";
import { AiError } from "./errors";
import { assertDomainAccess, authorizeAiAction } from "./policy.server";
import { loadInternalAiConfig } from "./config.server";
import {
  aiErrorCodeSchema,
  aiOperationSchema,
  providerIdSchema,
  usageAmountsSchema,
  usageFilterSchema,
  usageRequestSchema,
  usageReservationSchema,
} from "./contracts";
import type {
  ActualUsage,
  AiErrorCode,
  AiMetrics,
  AiPolicyContext,
  ModelPriceInput,
  StructuredCall,
  UsageAmounts,
  UsageFilter,
  UsageRequest,
  UsageReservation,
} from "./contracts";

const amount = z.number().int().nonnegative().safe().nullable();
const count = z.number().int().nonnegative().safe();
const metricsSchema = z
  .object({
    requestCount: count,
    successCount: count,
    failureCount: count,
    activeCount: count,
    inputTokens: amount,
    outputTokens: amount,
    costMicros: amount,
    estimatedCostMicros: amount,
    unknownUsageCount: count,
    currencies: z.array(
      z
        .object({
          currency: z.string().regex(/^[A-Z]{3}$/),
          costMicros: amount,
          estimatedCostMicros: amount,
        })
        .strict(),
    ),
    events: z.array(
      z
        .object({
          id: z.string().uuid(),
          requestId: z.string(),
          actorId: z.string().uuid(),
          operation: aiOperationSchema,
          courseId: z.string().uuid().nullable(),
          provider: providerIdSchema,
          model: z.string(),
          status: z.enum(["succeeded", "failed"]),
          inputTokens: amount,
          outputTokens: amount,
          costMicros: amount,
          estimatedCostMicros: amount,
          currency: z.string().regex(/^[A-Z]{3}$/),
          durationMs: count,
          errorCode: aiErrorCodeSchema.nullable(),
          createdAt: z.string(),
        })
        .strict(),
    ),
  })
  .strict();

export function usageDay(instant: string): string {
  const date = new Date(instant);
  if (!Number.isFinite(date.getTime())) throw new AiError("INVALID_INPUT", "Data inválida.");
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}
function safeInteger(value: bigint): number {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 0)
    throw new AiError("INVALID_INPUT", "O valor excede a precisão permitida.");
  return number;
}
export function pricePerMillionMicros(decimalPerToken: string): number {
  const match = /^(\d{1,30})(?:\.(\d{1,30}))?(?:[eE]([+-]?\d{1,2}))?$/.exec(decimalPerToken.trim());
  if (!match) throw new AiError("INVALID_INPUT", "Preço inválido.");
  const fraction = match[2] ?? "";
  const digits = BigInt(match[1]! + fraction);
  const exponent = fraction.length - Number(match[3] ?? 0) - 12;
  if (Math.abs(exponent) > 60) throw new AiError("INVALID_INPUT", "Preço inválido.");
  const scale = 10n ** BigInt(Math.abs(exponent));
  return safeInteger(exponent > 0 ? (digits + scale - 1n) / scale : digits * scale);
}
export function estimateCostMicros(
  input: number,
  output: number,
  price: { inputMicrosPerMillion: number; outputMicrosPerMillion: number },
): number {
  for (const value of [input, output, price.inputMicrosPerMillion, price.outputMicrosPerMillion])
    if (!Number.isSafeInteger(value) || value < 0)
      throw new AiError("INVALID_INPUT", "Tokens ou preço inválidos.");
  return safeInteger(
    (BigInt(input) * BigInt(price.inputMicrosPerMillion) +
      BigInt(output) * BigInt(price.outputMicrosPerMillion) +
      999999n) /
      1000000n,
  );
}
export function actualUsageFromResult(result: unknown): UsageAmounts {
  const value = result && typeof result === "object" ? (result as Record<string, unknown>) : {};
  const usage =
    value["usage"] && typeof value["usage"] === "object"
      ? (value["usage"] as Record<string, unknown>)
      : {};
  const token = (input: unknown) =>
    typeof input === "number" && Number.isSafeInteger(input) && input >= 0 ? input : null;
  // Do not serialize provider metadata: it may contain webhook signing secrets.
  return {
    inputTokens: token(usage["inputTokens"] ?? usage["tokens"]),
    outputTokens: token(usage["outputTokens"]),
    costMicros: null,
  };
}
function checked<T>(result: { data: T | null; error: { message: string } | null }): T {
  if (result.error) {
    const codes = [
      "UNAUTHORIZED",
      "FORBIDDEN",
      "AI_DISABLED",
      "TOOL_DISABLED",
      "LIMIT_REACHED",
      "CONFLICT",
      "INVALID_INPUT",
    ] as const;
    const code: AiErrorCode =
      codes.find((code) => code === result.error!.message) ?? "WORKER_UNAVAILABLE";
    throw new AiError(
      code,
      code === "LIMIT_REACHED"
        ? "Limite de uso atingido ou preço indisponível para garantir o teto configurado."
        : code === "CONFLICT"
          ? "Esta chamada já foi executada ou sua configuração mudou."
          : "Não foi possível registrar o consumo de IA.",
    );
  }
  if (result.data === null)
    throw new AiError("WORKER_UNAVAILABLE", "O controle de consumo está indisponível.");
  return result.data;
}
export async function reserveUsage(
  ctx: AiPolicyContext,
  input: UsageRequest,
): Promise<UsageReservation> {
  const parsed = usageRequestSchema.safeParse(input);
  if (!parsed.success) throw new AiError("INVALID_INPUT", "Solicitação de consumo inválida.");
  await authorizeAiAction(ctx, parsed.data.operation, parsed.data.scope);
  await loadInternalAiConfig(parsed.data.configVersion);
  const reservation = usageReservationSchema.parse(
    checked(
      await supabaseAdmin.rpc("ai_reserve_usage", {
        p_actor: ctx.actor.userId,
        p_request: parsed.data as Json,
      }),
    ),
  );
  if (ctx.execution.mode === "worker" && ctx.execution.token) {
    try {
      checked(
        await supabaseAdmin.rpc("ai_bind_usage_execution", {
          p_id: reservation.id,
          p_actor: ctx.actor.userId,
          p_job: ctx.execution.jobId,
          p_token: ctx.execution.token,
        }),
      );
    } catch (error) {
      await releaseUnusedReservation(reservation.id).catch(() => undefined);
      throw error;
    }
  }
  return reservation;
}
export async function releaseUnusedReservation(reservationId: string): Promise<void> {
  if (!z.string().uuid().safeParse(reservationId).success)
    throw new AiError("INVALID_INPUT", "Reserva inválida.");
  checked(await supabaseAdmin.rpc("ai_release_usage", { p_id: reservationId }));
}
export async function settleUsage(reservationId: string, actual: ActualUsage): Promise<void> {
  const amounts = usageAmountsSchema.safeParse({
    inputTokens: actual.inputTokens,
    outputTokens: actual.outputTokens,
    costMicros: actual.costMicros,
  });
  if (
    !z.string().uuid().safeParse(reservationId).success ||
    !amounts.success ||
    (actual.durationMs !== undefined &&
      (!Number.isSafeInteger(actual.durationMs) || actual.durationMs < 0)) ||
    (actual.errorCode != null && !aiErrorCodeSchema.safeParse(actual.errorCode).success)
  )
    throw new AiError("INVALID_INPUT", "Consumo inválido.");
  checked(
    await supabaseAdmin.rpc("ai_settle_usage", {
      p_id: reservationId,
      p_actual: {
        ...amounts.data,
        durationMs: actual.durationMs ?? 0,
        status: actual.status ?? "succeeded",
        errorCode: actual.errorCode ?? null,
      },
    }),
  );
}
export async function meterProviderCall<T>(
  ctx: AiPolicyContext,
  input: UsageRequest,
  call: () => Promise<{ value: T; usage: UsageAmounts }>,
): Promise<T> {
  const reservation = await reserveUsage(ctx, input);
  try {
    await authorizeAiAction(ctx, input.operation, input.scope);
    await loadInternalAiConfig(input.configVersion);
  } catch (error) {
    await releaseUnusedReservation(reservation.id).catch(() => undefined);
    throw error;
  }
  let started: boolean;
  try {
    started = checked(
      await supabaseAdmin.rpc("ai_start_usage", {
        p_id: reservation.id,
        p_actor: ctx.actor.userId,
      }),
    );
  } catch (error) {
    await releaseUnusedReservation(reservation.id).catch(() => undefined);
    throw error;
  }
  if (started !== true) {
    await releaseUnusedReservation(reservation.id).catch(() => undefined);
    throw new AiError("CONFLICT", "Esta chamada já começou em outra execução.");
  }
  const began = performance.now();
  const duration = () => Math.max(0, Math.round(performance.now() - began));
  let result: { value: T; usage: UsageAmounts };
  try {
    result = await call();
  } catch (error) {
    const code: AiErrorCode =
      error instanceof AiError
        ? error.code
        : NoObjectGeneratedError.isInstance(error)
          ? "INVALID_OUTPUT"
          : "PROVIDER_UNAVAILABLE";
    await settleUsage(reservation.id, {
      ...actualUsageFromResult(error),
      durationMs: duration(),
      status: "failed",
      errorCode: code,
    }).catch(() => undefined);
    throw new AiError(
      code,
      code === "INVALID_OUTPUT"
        ? "A IA retornou uma resposta inválida."
        : "O provedor não concluiu a chamada. Tente novamente.",
    );
  }
  await settleUsage(reservation.id, {
    ...result.usage,
    durationMs: duration(),
    status: "succeeded",
    errorCode: null,
  });
  return result.value;
}
export function estimateRequestInput(value: unknown): number {
  const text = JSON.stringify(value);
  if (text === undefined) throw new AiError("INVALID_INPUT", "Contexto inválido.");
  // UTF-8 bytes provide a conservative bound; reserve framing/schema overhead.
  return new TextEncoder().encode(text).byteLength + 1024;
}
export async function generateWithUsage<T>(
  ctx: AiPolicyContext,
  input: StructuredCall<T>,
): Promise<T> {
  await authorizeAiAction(ctx, input.operation, input.scope);
  const config = (await loadInternalAiConfig(input.configVersion)).document;
  if (config.limits.maxOutputTokens <= 0)
    throw new AiError("LIMIT_REACHED", "Configure um limite positivo de resposta.");
  const { buildAiInstructions, getGenerationModel } = await import("./providers.server");
  const instructions = buildAiInstructions(config.behavior);
  const schema = await zodSchema(input.schema).jsonSchema;
  const model = await getGenerationModel(config.version);
  const value = await meterProviderCall(
    ctx,
    {
      requestId: input.requestId,
      operation: input.operation,
      scope: input.scope,
      provider: config.generation.provider,
      model: config.generation.model,
      configVersion: config.version,
      estimatedInputTokens: estimateRequestInput({ instructions, prompt: input.prompt, schema }),
      maxOutputTokens: config.limits.maxOutputTokens,
    },
    async () => {
      const result = await generateText({
        model,
        instructions,
        prompt: input.prompt,
        output: Output.object({ schema: input.schema }),
        maxOutputTokens: config.limits.maxOutputTokens,
        maxRetries: 0,
        abortSignal: AbortSignal.timeout(120000),
        ...(config.connection.temperature && config.temperature !== null
          ? { temperature: config.temperature }
          : {}),
        providerOptions: { openai: { store: false } },
      });
      return { value: result.output, usage: actualUsageFromResult(result) };
    },
  );
  await authorizeAiAction(ctx, input.operation, input.scope);
  await loadInternalAiConfig(input.configVersion);
  return value;
}
export async function getAiMetrics(ctx: AiPolicyContext, filter: UsageFilter): Promise<AiMetrics> {
  await assertDomainAccess(ctx, { lessonIds: [] }, "admin");
  const parsed = usageFilterSchema.safeParse(filter);
  if (!parsed.success || Date.parse(parsed.data.from) >= Date.parse(parsed.data.to))
    throw new AiError("INVALID_INPUT", "Selecione um período válido.");
  const data = checked(
    await supabaseAdmin.rpc("ai_usage_metrics", {
      p_actor: ctx.actor.userId,
      p_filter: parsed.data as Json,
    }),
  );
  await assertDomainAccess(ctx, { lessonIds: [] }, "admin");
  return metricsSchema.parse(data);
}
export async function setAiModelPrice(
  ctx: AiPolicyContext,
  input: ModelPriceInput,
): Promise<{ id: string }> {
  await assertDomainAccess(ctx, { lessonIds: [] }, "admin");
  const parsed = z
    .object({
      provider: z.enum(["lovable", "vercel", "openai"]),
      model: z.string().min(1).max(200),
      currency: z.string().regex(/^[A-Z]{3}$/),
      inputMicrosPerMillion: z.number().int().nonnegative().safe(),
      outputMicrosPerMillion: z.number().int().nonnegative().safe(),
      source: z.enum(["manual", "provider_catalog"]),
    })
    .strict()
    .safeParse(input);
  if (!parsed.success) throw new AiError("INVALID_INPUT", "Preço inválido.");
  const result = checked(
    await supabaseAdmin.rpc("ai_set_model_price", {
      p_actor: ctx.actor.userId,
      p_price: parsed.data,
    }),
  );
  return z.object({ id: z.string().uuid() }).parse(result);
}

export async function embedWithUsage(
  ctx: AiPolicyContext,
  input: {
    requestId: string;
    operation: import("./contracts").AiOperation;
    scope: import("./contracts").AiScope;
    configVersion: number;
    texts: string[];
    contentIndexId?: string;
  },
) {
  if (
    !z
      .array(
        z
          .string()
          .min(1)
          .max(20000)
          .refine((text) => text.trim().length > 0),
      )
      .min(1)
      .max(32)
      .safeParse(input.texts).success
  )
    throw new AiError("INVALID_INPUT", "Informe textos não vazios para a vetorização.");
  await authorizeAiAction(ctx, input.operation, input.scope);
  const config = (await loadInternalAiConfig(input.configVersion)).document;
  const { getActiveIndexSpec } = await import("./retrieval.server");
  const selected = input.contentIndexId
    ? await getActiveIndexSpec(ctx, input.contentIndexId)
    : {
        provider: config.embeddings.provider,
        model: config.embeddings.model,
        dimension: config.embeddings.dimension,
      };
  if (!selected.model || selected.dimension < 1 || selected.dimension > 16000)
    throw new AiError(
      "MODEL_UNSUPPORTED",
      "Selecione um modelo e uma dimensão compatíveis com o índice.",
    );
  const { getEmbeddingModel } = await import("./providers.server");
  const model = await getEmbeddingModel(config.version, selected),
    vectors: number[][] = [];
  for (let position = 0; position < input.texts.length; position++) {
    const text = input.texts[position]!;
    const vector = await meterProviderCall(
      ctx,
      {
        requestId: `${input.requestId}:${position}`,
        operation: input.operation,
        scope: input.scope,
        configVersion: config.version,
        provider: selected.provider,
        model: selected.model,
        estimatedInputTokens: estimateRequestInput(text),
        maxOutputTokens: 0,
        ...(input.contentIndexId ? { contentIndexId: input.contentIndexId } : {}),
      },
      async () => {
        const result = await embed({
          model,
          value: text,
          dimensions: selected.dimension,
          maxRetries: 0,
          abortSignal: AbortSignal.timeout(120000),
        });
        return {
          value: result.embedding,
          usage: { ...actualUsageFromResult(result), outputTokens: 0 },
        };
      },
    );
    if (
      vector.length !== selected.dimension ||
      vector.some((value) => !Number.isFinite(value)) ||
      !vector.some((value) => value !== 0)
    )
      throw new AiError(
        "INVALID_OUTPUT",
        "O provedor retornou um vetor vazio ou incompatível com a dimensão do índice.",
      );
    vectors.push(vector);
  }
  await authorizeAiAction(ctx, input.operation, input.scope);
  await loadInternalAiConfig(config.version);
  if (input.contentIndexId) await getActiveIndexSpec(ctx, input.contentIndexId);
  return { vectors, modelId: selected.model, dimension: selected.dimension };
}
