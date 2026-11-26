import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Database } from "@/integrations/supabase/types";
import { aiScopeSchema } from "@/lib/ai/contracts";
import type { AiJob, AiPolicyContext, AiScope } from "@/lib/ai/contracts";
import { AiError } from "@/lib/ai/errors";
import { assertDomainAccess, authorizeAiAction } from "@/lib/ai/policy.server";
import { enqueueAiJob, getAiJob } from "@/lib/ai/jobs.server";
import { loadInternalAiConfig } from "@/lib/ai/config.server";
import { assessmentResult } from "@/lib/assessments/repository.server";
import {
  sendSupportMessageSchema,
  supportAnswerSchema,
  supportConversationSchema,
  supportMessageSchema,
} from "./contracts";
import type { SupportAnswer, SupportConversation, SupportMessage } from "./contracts";
type MessageRow = Database["public"]["Tables"]["ai_messages"]["Row"];
export async function readOwnedConversation(
  ctx: AiPolicyContext,
  id: string,
): Promise<SupportConversation> {
  if (!z.string().uuid().safeParse(id).success)
    throw new AiError("INVALID_INPUT", "Conversa inválida.");
  await assertDomainAccess(ctx, { lessonIds: [] }, "read");
  const row = assessmentResult(
    await supabaseAdmin
      .from("ai_conversations")
      .select("id,user_id,scope,created_at")
      .eq("id", id)
      .eq("user_id", ctx.actor.userId)
      .limit(1),
  )[0];
  if (!row) throw new AiError("NOT_FOUND", "Conversa não encontrada.");
  const conversation = supportConversationSchema.parse({
    id: row.id,
    userId: row.user_id,
    scope: row.scope,
    createdAt: row.created_at,
  });
  await assertDomainAccess(ctx, conversation.scope, "read");
  return conversation;
}
export async function createSupportConversation(
  ctx: AiPolicyContext,
  scope: AiScope,
): Promise<SupportConversation> {
  if (ctx.execution.mode !== "session")
    throw new AiError("FORBIDDEN", "Inicie a conversa na plataforma.");
  const parsed = aiScopeSchema.safeParse(scope);
  if (!parsed.success) throw new AiError("INVALID_INPUT", "Contexto inválido.");
  await assertDomainAccess(ctx, parsed.data, "read");
  const row = assessmentResult(
    await supabaseAdmin
      .from("ai_conversations")
      .insert({ user_id: ctx.actor.userId, scope: parsed.data })
      .select("id"),
  )[0];
  if (!row) throw new AiError("WORKER_UNAVAILABLE", "Não foi possível criar a conversa.");
  return readOwnedConversation(ctx, row.id);
}
export async function listSupportConversations(
  ctx: AiPolicyContext,
  query: { cursor?: string; limit: number },
) {
  const parsed = z
    .object({ cursor: z.string().uuid().optional(), limit: z.number().int().min(1).max(50) })
    .strict()
    .safeParse(query);
  if (!parsed.success) throw new AiError("INVALID_INPUT", "Filtro de conversas inválido.");
  await assertDomainAccess(ctx, { lessonIds: [] }, "read");
  let request = ctx.supabase
    .from("ai_conversations")
    .select("id,user_id,scope,created_at")
    .eq("user_id", ctx.actor.userId)
    .order("id")
    .limit(parsed.data.limit + 1);
  if (parsed.data.cursor) request = request.gt("id", parsed.data.cursor);
  const rows = assessmentResult(await request),
    page = rows.slice(0, parsed.data.limit);
  await assertDomainAccess(ctx, { lessonIds: [] }, "read");
  return {
    conversations: page.map((row) =>
      supportConversationSchema.parse({
        id: row.id,
        userId: row.user_id,
        scope: row.scope,
        createdAt: row.created_at,
      }),
    ),
    nextCursor: rows.length > page.length ? page.at(-1)!.id : null,
  };
}
export function renderSupportText(answer: SupportAnswer): string {
  if (answer.insufficient)
    return "Não encontrei informações suficientes nas fontes autorizadas para responder. Você pode solicitar atendimento humano.";
  if (answer.actions.length)
    return "A solicitação foi registrada para revisão do professor. Acompanhe a tarefa abaixo.";
  return answer.sources.length
    ? "Encontrei estas informações nas fontes oficiais. Confira os trechos e as referências abaixo."
    : "Consulte os dados registrados abaixo. Informação ausente não foi presumida.";
}
export async function messageDto(ctx: AiPolicyContext, row: MessageRow): Promise<SupportMessage> {
  const base = {
    id: row.id,
    conversationId: row.conversation_id,
    sequence: row.sequence,
    role: row.role,
    replyToMessageId: row.reply_to_message_id,
    createdAt: row.created_at,
  };
  if (row.role === "user")
    return supportMessageSchema.parse({
      ...base,
      text: z.object({ text: z.string() }).parse(row.content).text,
      sources: [],
      facts: [],
      actions: [],
      insufficient: false,
      offerHuman: false,
    });
  const { revalidateSupportAnswer } = await import("../ai/support.server");
  const answer = await revalidateSupportAnswer(ctx, supportAnswerSchema.parse(row.content), false);
  return supportMessageSchema.parse({ ...base, text: renderSupportText(answer), ...answer });
}
export async function getSupportConversation(
  ctx: AiPolicyContext,
  id: string,
  before?: number,
): Promise<{
  conversation: SupportConversation;
  messages: SupportMessage[];
  nextBefore: number | null;
  jobs: AiJob[];
}> {
  const conversation = await readOwnedConversation(ctx, id);
  if (before !== undefined && (!Number.isSafeInteger(before) || before < 1))
    throw new AiError("INVALID_INPUT", "Página de conversa inválida.");
  let request = supabaseAdmin
    .from("ai_messages")
    .select("*")
    .eq("conversation_id", id)
    .order("sequence", { ascending: false })
    .limit(51);
  if (before !== undefined) request = request.lt("sequence", before);
  const rows = assessmentResult(await request),
    page = rows.slice(0, 50).reverse(),
    messages = await Promise.all(page.map((row) => messageDto(ctx, row)));
  const awaiting = page.filter(
    (row) => row.role === "user" && !page.some((answer) => answer.reply_to_message_id === row.id),
  );
  const jobRows = awaiting.length
    ? assessmentResult(
        await supabaseAdmin
          .from("ai_jobs")
          .select("id")
          .eq("actor_id", ctx.actor.userId)
          .eq("operation", "support_chat")
          .in(
            "idempotency_key",
            awaiting.map((row) => `support:${row.id}`),
          ),
      )
    : [];
  const jobs = await Promise.all(jobRows.map((row) => getAiJob(ctx, row.id)));
  await readOwnedConversation(ctx, id);
  return { conversation, messages, nextBefore: rows.length > 50 ? page[0]!.sequence : null, jobs };
}
export async function sendSupportMessage(
  ctx: AiPolicyContext,
  input: z.infer<typeof sendSupportMessageSchema>,
) {
  if (ctx.execution.mode !== "session")
    throw new AiError("FORBIDDEN", "Envie mensagens pela plataforma.");
  const parsed = sendSupportMessageSchema.safeParse(input);
  if (!parsed.success)
    throw new AiError("INVALID_INPUT", "Digite uma mensagem de até 4000 caracteres.");
  const conversation = await readOwnedConversation(ctx, parsed.data.conversationId);
  await authorizeAiAction(ctx, "support_chat", conversation.scope);
  const config = await loadInternalAiConfig();
  const row = assessmentResult(
    await supabaseAdmin.rpc("ai_enqueue_support_message", {
      p_actor: ctx.actor.userId,
      p_conversation: conversation.id,
      p_text: parsed.data.text,
      p_key: parsed.data.idempotencyKey,
      p_config: config.document.version,
    }),
  ) as unknown as MessageRow;
  const job = await enqueueAiJob(ctx, {
    operation: "support_chat",
    scope: conversation.scope,
    payload: { conversationId: conversation.id, messageId: row.id },
    idempotencyKey: `support:${row.id}`,
  });
  return { message: await messageDto(ctx, row), job };
}
