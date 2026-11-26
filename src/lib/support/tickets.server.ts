import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Json } from "@/integrations/supabase/types";
import type { AiPolicyContext } from "@/lib/ai/contracts";
import { AiError } from "@/lib/ai/errors";
import { actorFromContext, assertDomainAccess, authorizeAiAction } from "@/lib/ai/policy.server";
import { readOwnedConversation, messageDto } from "./conversation.server";
import {
  supportTicketSchema,
  ticketQuerySchema,
  ticketReplySchema,
  ticketRequestSchema,
  ticketUpdateSchema,
} from "./contracts";
import type { SupportMessage, SupportTicket, TicketPage, TicketUpdate } from "./contracts";
function checked<T>(result: { data: T | null; error: { message: string } | null }): T {
  if (result.error) {
    const code = z
      .enum([
        "FORBIDDEN",
        "NOT_FOUND",
        "CONFLICT",
        "INVALID_INPUT",
        "CONTENT_NOT_READY",
        "TOOL_DISABLED",
        "LIMIT_REACHED",
      ])
      .safeParse(result.error.message);
    throw new AiError(
      code.success ? code.data : "WORKER_UNAVAILABLE",
      code.success && code.data === "CONFLICT"
        ? "Este atendimento mudou. Atualize antes de tentar novamente."
        : "Não foi possível confirmar o atendimento. Tente novamente.",
    );
  }
  if (result.data === null) throw new AiError("NOT_FOUND", "Atendimento não encontrado.");
  return result.data;
}
function requireSession(ctx: AiPolicyContext) {
  if (ctx.execution.mode !== "session")
    throw new AiError("FORBIDDEN", "Confirme o atendimento na plataforma.");
}
export async function getSupportTicket(ctx: AiPolicyContext, id: string): Promise<SupportTicket> {
  if (!z.string().uuid().safeParse(id).success)
    throw new AiError("INVALID_INPUT", "Atendimento inválido.");
  const actor = await actorFromContext({ userId: ctx.actor.userId, supabase: ctx.supabase });
  let query = supabaseAdmin.from("ai_support_tickets").select("*").eq("id", id);
  if (!actor.roles.includes("admin")) query = query.eq("user_id", actor.userId);
  const row = checked(await query.limit(1))[0];
  if (!row) throw new AiError("NOT_FOUND", "Atendimento não encontrado.");
  const replies = checked(
    await supabaseAdmin
      .from("ai_ticket_replies")
      .select("id,author_id,text,created_at")
      .eq("ticket_id", id)
      .order("created_at")
      .order("id")
      .limit(100),
  );
  await assertDomainAccess(
    ctx,
    { lessonIds: [] },
    actor.roles.includes("admin") ? "admin" : "read",
  );
  // The human explicitly shares this immutable snapshot. It grants no conversation access.
  return supportTicketSchema.parse({
    id: row.id,
    protocol: row.protocol,
    userId: row.user_id,
    conversationId: row.conversation_id,
    subject: row.subject,
    summary: row.summary,
    status: row.status,
    revision: row.revision,
    sharedMessages: row.shared_messages,
    replies: replies.map((reply) => ({
      id: reply.id,
      authorId: reply.author_id,
      text: reply.text,
      createdAt: reply.created_at,
    })),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}
export async function createSupportTicket(
  ctx: AiPolicyContext,
  input: z.infer<typeof ticketRequestSchema>,
): Promise<SupportTicket> {
  requireSession(ctx);
  const parsed = ticketRequestSchema.safeParse(input);
  if (!parsed.success)
    throw new AiError("INVALID_INPUT", "Confira assunto e mensagens selecionadas.");
  const conversation = await readOwnedConversation(ctx, parsed.data.conversationId);
  await authorizeAiAction(ctx, "create_ticket", conversation.scope);
  const messages: SupportMessage[] = [];
  if (parsed.data.selectedMessageIds.length) {
    const rows = checked(
      await supabaseAdmin
        .from("ai_messages")
        .select("*")
        .eq("conversation_id", conversation.id)
        .in("id", parsed.data.selectedMessageIds)
        .order("sequence"),
    );
    if (rows.length !== parsed.data.selectedMessageIds.length)
      throw new AiError("FORBIDDEN", "Selecione apenas mensagens desta conversa.");
    for (const row of rows) messages.push(await messageDto(ctx, row));
  }
  await readOwnedConversation(ctx, conversation.id);
  await authorizeAiAction(ctx, "create_ticket", conversation.scope);
  const id = z
    .string()
    .uuid()
    .parse(
      checked(
        await supabaseAdmin.rpc("ai_create_support_ticket", {
          p_actor: ctx.actor.userId,
          p_request: parsed.data,
          p_messages: messages as Json,
        }),
      ),
    );
  return getSupportTicket(ctx, id);
}
export async function listSupportTickets(
  ctx: AiPolicyContext,
  query: z.input<typeof ticketQuerySchema>,
): Promise<TicketPage> {
  const parsed = ticketQuerySchema.safeParse(query);
  if (!parsed.success) throw new AiError("INVALID_INPUT", "Filtro de atendimentos inválido.");
  const actor = await actorFromContext({ userId: ctx.actor.userId, supabase: ctx.supabase });
  let request = ctx.supabase
    .from("ai_support_tickets")
    .select("id")
    .order("id")
    .limit(parsed.data.limit + 1);
  if (!actor.roles.includes("admin")) request = request.eq("user_id", actor.userId);
  if (parsed.data.status) request = request.eq("status", parsed.data.status);
  if (parsed.data.cursor) request = request.gt("id", parsed.data.cursor);
  const rows = checked(await request),
    page = rows.slice(0, parsed.data.limit);
  return {
    tickets: await Promise.all(page.map((row) => getSupportTicket(ctx, row.id))),
    nextCursor: rows.length > page.length ? page.at(-1)!.id : null,
  };
}
export async function replySupportTicket(
  ctx: AiPolicyContext,
  input: z.infer<typeof ticketReplySchema>,
): Promise<SupportTicket> {
  requireSession(ctx);
  await assertDomainAccess(ctx, { lessonIds: [] }, "admin");
  const parsed = ticketReplySchema.safeParse(input);
  if (!parsed.success)
    throw new AiError("INVALID_INPUT", "Digite uma resposta de até 8000 caracteres.");
  const id = checked(
    await supabaseAdmin.rpc("ai_update_support_ticket", {
      p_actor: ctx.actor.userId,
      p_ticket: parsed.data.ticketId,
      p_revision: parsed.data.expectedRevision,
      p_reply: parsed.data.text,
    }),
  );
  return getSupportTicket(ctx, z.string().uuid().parse(id));
}
export async function updateSupportTicket(
  ctx: AiPolicyContext,
  input: TicketUpdate,
): Promise<SupportTicket> {
  requireSession(ctx);
  await assertDomainAccess(ctx, { lessonIds: [] }, "admin");
  const parsed = ticketUpdateSchema.safeParse(input);
  if (!parsed.success) throw new AiError("INVALID_INPUT", "Estado de atendimento inválido.");
  const id = checked(
    await supabaseAdmin.rpc("ai_update_support_ticket", {
      p_actor: ctx.actor.userId,
      p_ticket: parsed.data.ticketId,
      p_revision: parsed.data.expectedRevision,
      p_status: parsed.data.status,
    }),
  );
  return getSupportTicket(ctx, z.string().uuid().parse(id));
}
