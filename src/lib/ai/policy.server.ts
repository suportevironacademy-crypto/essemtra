import { z } from "zod";
import { aiErrorCodeSchema, aiScopeSchema, aiToolNames, roleSchema } from "./contracts";
import type { Actor, AiOperation, AiPolicyContext, AiScope } from "./contracts";
import { AiError } from "./errors";

export async function actorFromContext(context: {
  userId: string;
  supabase: AiPolicyContext["supabase"];
}): Promise<Actor> {
  if (!z.string().uuid().safeParse(context.userId).success)
    throw new AiError("UNAUTHORIZED", "Entre na sua conta para continuar.");
  const { data, error } = await context.supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", context.userId);
  const roles = (data ?? []).flatMap(({ role }) => {
    const value = roleSchema.safeParse(role);
    return value.success ? [value.data] : [];
  });
  if (error || !roles.length)
    throw new AiError("UNAUTHORIZED", "Não foi possível confirmar as permissões da conta.");
  return { userId: context.userId, roles };
}

export async function assertDomainAccess(
  ctx: AiPolicyContext,
  scope: AiScope,
  access: "read" | "teach" | "admin",
): Promise<void> {
  const parsed = aiScopeSchema.safeParse(scope);
  if (!parsed.success) throw new AiError("INVALID_INPUT", "Selecione um contexto válido.");
  const actor = await actorFromContext({ userId: ctx.actor.userId, supabase: ctx.supabase });
  if (access === "admin") {
    if (!actor.roles.includes("admin"))
      throw new AiError("FORBIDDEN", "Esta operação exige um administrador.");
    return;
  }
  if (access === "teach" && !actor.roles.some((role) => role === "professor" || role === "admin"))
    throw new AiError("FORBIDDEN", "Apenas o professor responsável pode executar esta operação.");
  const { data, error } = await ctx.supabase.rpc("academy_authorize_scope", {
    p_actor: actor.userId,
    p_scope: parsed.data,
    p_access: access,
  });
  if (error || data !== true)
    throw new AiError("FORBIDDEN", "Você não tem acesso a este conteúdo.");
}

export async function authorizeAiAction(
  ctx: AiPolicyContext,
  operation: AiOperation,
  scope: AiScope,
): Promise<void> {
  const access =
    operation === "test_connection"
      ? "admin"
      : [
            "generate_exercise",
            "generate_exam",
            "analyze_attempt",
            "analyze_answers",
            "create_review",
            "extract_material",
            "index_content",
          ].includes(operation)
        ? "teach"
        : "read";
  await assertDomainAccess(ctx, scope, access);
  if (operation === "extract_material") {
    await assertExecutionLease(ctx);
    return;
  }
  const { loadInternalAiConfig } = await import("./config.server");
  const config = (await loadInternalAiConfig()).document;
  if (!["test_connection", "create_ticket"].includes(operation) && !config.enabled)
    throw new AiError("AI_DISABLED", "A inteligência artificial está desativada.");
  if (
    !["test_connection", "create_ticket"].includes(operation) &&
    config.connection.status !== "ok"
  )
    throw new AiError(
      "PROVIDER_UNAVAILABLE",
      "A conexão da IA precisa ser testada pelo administrador.",
    );
  const tool = aiToolNames.find((name) => name === operation);
  if (tool && !config.permissions[tool])
    throw new AiError("TOOL_DISABLED", "Esta ferramenta está desativada pelo administrador.");
  await assertExecutionLease(ctx);
  if (
    ctx.execution.mode === "worker" &&
    [
      "generate_exam",
      "generate_exercise",
      "create_review",
      "analyze_attempt",
      "analyze_answers",
    ].includes(operation)
  ) {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const result = await supabaseAdmin.rpc("ai_assert_automation_job", {
      p_job: ctx.execution.jobId,
    });
    if (result.error || result.data !== true) {
      const code = aiErrorCodeSchema.safeParse(result.error?.message);
      throw new AiError(
        code.success ? code.data : "WORKER_UNAVAILABLE",
        "A automação não está mais autorizada neste contexto.",
      );
    }
  }
}
async function assertExecutionLease(ctx: AiPolicyContext): Promise<void> {
  if (ctx.execution.mode !== "worker" || !ctx.execution.token) return;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const result = await supabaseAdmin.rpc("ai_assert_job_execution", {
    p_actor: ctx.actor.userId,
    p_job: ctx.execution.jobId,
    p_token: ctx.execution.token,
  });
  if (result.error || result.data !== true) {
    const code = aiErrorCodeSchema.safeParse(result.error?.message);
    throw new AiError(
      code.success ? code.data : "WORKER_UNAVAILABLE",
      "Esta execução foi encerrada ou substituída.",
    );
  }
}
