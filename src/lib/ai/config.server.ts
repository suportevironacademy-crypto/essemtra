import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Json } from "@/integrations/supabase/types";
import { AiError } from "./errors";
import { assertDomainAccess } from "./policy.server";
import {
  aiConfigPatchSchema,
  connectionResultSchema,
  providerIdSchema,
  publicAiConfigSchema,
} from "./contracts";
import type {
  AiConfigPatch,
  AiErrorCode,
  AiPolicyContext,
  ConnectionResult,
  ProviderId,
  PublicAiConfig,
} from "./contracts";

const credentialSchema = z
  .object({
    source: z.enum(["environment", "vault", "removed"]),
    secretId: z.string().uuid().nullable(),
  })
  .strict();
const internalSchema = z
  .object({
    document: publicAiConfigSchema,
    credentials: z.object({
      lovable: credentialSchema,
      vercel: credentialSchema,
      openai: credentialSchema,
    }),
    vaultAvailable: z.boolean(),
  })
  .strict();
export type InternalAiConfig = z.infer<typeof internalSchema>;

function checked<T>(result: { data: T | null; error: { message: string } | null }): T {
  if (result.error) {
    const known = ["CONFLICT", "FORBIDDEN", "INVALID_INPUT", "PROVIDER_UNAVAILABLE"] as const;
    const code: AiErrorCode =
      known.find((code) => code === result.error!.message) ?? "PROVIDER_UNAVAILABLE";
    throw new AiError(
      code,
      code === "CONFLICT"
        ? "A configuração mudou. Recarregue antes de continuar."
        : code === "INVALID_INPUT"
          ? "Configure modelos, limites positivos e teste a conexão antes de ativar."
          : "Não foi possível acessar a configuração segura de IA.",
    );
  }
  if (result.data === null)
    throw new AiError("PROVIDER_UNAVAILABLE", "A configuração de IA está indisponível.");
  return result.data;
}
function environmentCredential(provider: ProviderId): string | undefined {
  const value =
    provider === "lovable"
      ? process.env["LOVABLE_API_KEY"]
      : provider === "vercel"
        ? process.env["AI_GATEWAY_API_KEY"] || process.env["VERCEL_OIDC_TOKEN"]
        : process.env["OPENAI_API_KEY"];
  return value?.trim() || undefined;
}
export function credentialConfigured(config: InternalAiConfig, provider: ProviderId): boolean {
  const reference = config.credentials[provider];
  return reference.source === "vault"
    ? config.vaultAvailable && reference.secretId !== null
    : reference.source === "environment" && !!environmentCredential(provider);
}
function publicConfig(config: InternalAiConfig): PublicAiConfig {
  const doc = config.document;
  return publicAiConfigSchema.parse({
    ...doc,
    generation: {
      ...doc.generation,
      secretConfigured: credentialConfigured(config, doc.generation.provider),
    },
    embeddings: {
      ...doc.embeddings,
      secretConfigured: credentialConfigured(config, doc.embeddings.provider),
    },
  });
}
export async function loadInternalAiConfig(version?: number): Promise<InternalAiConfig> {
  return internalSchema.parse(
    checked(
      await supabaseAdmin.rpc(
        "ai_internal_configuration",
        version === undefined ? {} : { p_version: version },
      ),
    ),
  );
}
export async function getAiConfig(ctx: AiPolicyContext): Promise<PublicAiConfig> {
  await assertDomainAccess(ctx, { lessonIds: [] }, "admin");
  const config = await loadInternalAiConfig();
  await assertDomainAccess(ctx, { lessonIds: [] }, "admin");
  return publicConfig(config);
}
export async function saveAiConfig(
  ctx: AiPolicyContext,
  input: { expectedVersion: number; patch: AiConfigPatch },
): Promise<PublicAiConfig> {
  await assertDomainAccess(ctx, { lessonIds: [] }, "admin");
  const parsed = z
    .object({ expectedVersion: z.number().int().positive(), patch: aiConfigPatchSchema })
    .strict()
    .safeParse(input);
  if (!parsed.success) throw new AiError("INVALID_INPUT", "Confira os campos da configuração.");
  const current = publicConfig(await loadInternalAiConfig(parsed.data.expectedVersion));
  const patch = parsed.data.patch;
  const next = publicAiConfigSchema.parse({
    ...current,
    ...patch,
    generation: { ...current.generation, ...patch.generation },
    embeddings: { ...current.embeddings, ...patch.embeddings },
  });
  const internal = await loadInternalAiConfig(current.version);
  next.generation.secretConfigured = credentialConfigured(internal, next.generation.provider);
  next.embeddings.secretConfigured = credentialConfigured(internal, next.embeddings.provider);
  const changedConnection =
    current.generation.provider !== next.generation.provider ||
    current.generation.model !== next.generation.model ||
    current.embeddings.provider !== next.embeddings.provider ||
    current.embeddings.model !== next.embeddings.model ||
    current.embeddings.dimension !== next.embeddings.dimension ||
    current.temperature !== next.temperature;
  if (changedConnection) {
    if (patch.enabled === true)
      throw new AiError("INVALID_INPUT", "Salve e teste a nova conexão antes de ativar.");
    next.enabled = false;
  }
  if (
    next.enabled &&
    (Object.entries(next.limits).some(
      ([key, value]) =>
        [
          "globalDailyRequests",
          "userDailyRequests",
          "requestsPerMinute",
          "maxConcurrent",
          "maxInputTokens",
          "maxOutputTokens",
        ].includes(key) &&
        (typeof value !== "number" || value <= 0),
    ) ||
      (next.limits.dailyBudgetMicros !== null && next.limits.dailyBudgetMicros <= 0) ||
      !next.generation.secretConfigured ||
      !next.embeddings.secretConfigured ||
      !next.generation.model ||
      !next.embeddings.model ||
      !next.embeddings.dimension ||
      current.connection.status !== "ok" ||
      !current.connection.structuredOutput ||
      !current.connection.tools ||
      !current.connection.embeddings)
  )
    throw new AiError(
      "INVALID_INPUT",
      "Informe limites positivos e teste os modelos e as credenciais antes de ativar.",
    );
  checked(
    await supabaseAdmin.rpc("ai_save_configuration", {
      p_actor: ctx.actor.userId,
      p_expected: current.version,
      p_document: next as Json,
    }),
  );
  return getAiConfig(ctx);
}
export async function replaceProviderSecret(
  ctx: AiPolicyContext,
  input: { provider: ProviderId; secret: string },
): Promise<{ configured: boolean }> {
  await assertDomainAccess(ctx, { lessonIds: [] }, "admin");
  const parsed = z
    .object({
      provider: providerIdSchema,
      secret: z
        .string()
        .trim()
        .min(12)
        .max(4096)
        .refine((value) => !/[\r\n]/.test(value)),
    })
    .strict()
    .safeParse(input);
  if (!parsed.success) throw new AiError("INVALID_INPUT", "Informe uma credencial válida.");
  if (!(await loadInternalAiConfig()).vaultAvailable)
    throw new AiError(
      "PROVIDER_UNAVAILABLE",
      "O armazenamento seguro de credenciais está indisponível.",
    );
  checked(
    await supabaseAdmin.rpc("ai_change_provider_secret", {
      p_actor: ctx.actor.userId,
      p_provider: parsed.data.provider,
      p_secret: parsed.data.secret,
    }),
  );
  return { configured: true };
}
export async function removeProviderSecret(
  ctx: AiPolicyContext,
  provider: ProviderId,
): Promise<{ configured: false }> {
  await assertDomainAccess(ctx, { lessonIds: [] }, "admin");
  if (!providerIdSchema.safeParse(provider).success)
    throw new AiError("INVALID_INPUT", "Provedor inválido.");
  checked(
    await supabaseAdmin.rpc("ai_change_provider_secret", {
      p_actor: ctx.actor.userId,
      p_provider: provider,
    }),
  );
  return { configured: false };
}
export async function resolveProviderCredential(
  provider: ProviderId,
  configVersion: number,
): Promise<string> {
  const config = await loadInternalAiConfig(configVersion);
  const reference = config.credentials[provider];
  if (reference.source === "removed")
    throw new AiError(
      "PROVIDER_UNAVAILABLE",
      "Cadastre uma credencial para o provedor selecionado.",
    );
  if (reference.source === "environment") {
    const value = environmentCredential(provider);
    if (value) return value;
  } else if (reference.secretId && config.vaultAvailable) {
    const result = await supabaseAdmin.rpc("ai_read_provider_secret", {
      p_provider: provider,
      p_version: configVersion,
    });
    if (result.error) checked(result);
    if (result.data) return result.data;
  }
  throw new AiError("PROVIDER_UNAVAILABLE", "A credencial deste provedor não está configurada.");
}
export async function testProviderConnection(
  ctx: AiPolicyContext,
  input: { configVersion: number },
): Promise<ConnectionResult> {
  await assertDomainAccess(ctx, { lessonIds: [] }, "admin");
  const version = z.number().int().positive().parse(input.configVersion);
  const config = await loadInternalAiConfig(version);
  let connection: ConnectionResult;
  try {
    const { probeProviderConnection } = await import("./providers.server");
    connection = await probeProviderConnection(ctx, config);
  } catch (error) {
    connection = {
      status: "error",
      testedAt: new Date().toISOString(),
      configVersion: version,
      errorCode: error instanceof AiError ? error.code : "PROVIDER_UNAVAILABLE",
      structuredOutput: false,
      tools: false,
      embeddings: false,
      temperature: false,
    };
  }
  await assertDomainAccess(ctx, { lessonIds: [] }, "admin");
  checked(
    await supabaseAdmin.rpc("ai_record_connection", {
      p_actor: ctx.actor.userId,
      p_version: version,
      p_connection: connection as Json,
    }),
  );
  return connectionResultSchema.parse(connection);
}
