import { z } from "zod";
import type { AiPolicyContext } from "./contracts";
import {
  activityCursorSchema,
  activityInputSchema,
  activityItemSchema,
} from "./activity-contracts";
import type { ActivityPage } from "./activity-contracts";
import { AiError } from "./errors";
import { assessmentResult } from "@/lib/assessments/repository.server";
export async function listAiActivity(
  ctx: AiPolicyContext,
  input: { cursor?: string; limit: number },
): Promise<ActivityPage> {
  const parsed = activityInputSchema.safeParse(input);
  if (!parsed.success) throw new AiError("INVALID_INPUT", "Selecione uma página válida.");
  let cursor: z.infer<typeof activityCursorSchema> | undefined;
  if (parsed.data.cursor) {
    try {
      cursor = activityCursorSchema.parse(
        JSON.parse(Buffer.from(parsed.data.cursor, "base64url").toString("utf8")),
      );
    } catch {
      throw new AiError("INVALID_INPUT", "Página inválida.");
    }
  }
  const result = z
    .object({ items: z.array(activityItemSchema), unreadCount: z.number().int().nonnegative() })
    .parse(
      assessmentResult(
        await ctx.supabase.rpc("ai_list_activity", {
          p_actor: ctx.actor.userId,
          p_limit: parsed.data.limit,
          ...(cursor ? { p_cursor: cursor } : {}),
        }),
      ),
    );
  const items = result.items.slice(0, parsed.data.limit),
    last = items.at(-1);
  return {
    items,
    unreadCount: result.unreadCount,
    nextCursor:
      result.items.length > parsed.data.limit && last
        ? Buffer.from(
            JSON.stringify({ createdAt: last.createdAt, kind: last.kind, id: last.id }),
          ).toString("base64url")
        : null,
  };
}
export async function markAiNotificationRead(
  ctx: AiPolicyContext,
  notificationId: string,
): Promise<void> {
  if (ctx.execution.mode !== "session")
    throw new AiError("FORBIDDEN", "Confirme a leitura na plataforma.");
  if (!z.string().uuid().safeParse(notificationId).success)
    throw new AiError("INVALID_INPUT", "Notificação inválida.");
  const result = await ctx.supabase.rpc("ai_mark_notification_read", {
    p_actor: ctx.actor.userId,
    p_id: notificationId,
  });
  if (result.error) assessmentResult(result);
}
