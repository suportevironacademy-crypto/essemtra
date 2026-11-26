import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { apiResult } from "@/lib/ai/errors";
import {
  helpArticleDraftSchema,
  recommendationRequestSchema,
  sendSupportMessageSchema,
  ticketRequestSchema,
  ticketQuerySchema,
  ticketReplySchema,
  ticketUpdateSchema,
} from "./support/contracts";
import { aiScopeSchema } from "./ai/contracts";
export const getStudentContextFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({}).strict())
  .handler(async ({ context }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("./ai/policy.server");
      const { getStudentContext } = await import("./ai/support-context.server");
      return getStudentContext({
        actor: await actorFromContext(context),
        supabase: context.supabase,
        execution: { mode: "session" },
      });
    }),
  );
export const recommendContentFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(recommendationRequestSchema)
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("./ai/policy.server");
      const { recommendContent } = await import("./ai/recommendations.server");
      return recommendContent(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data,
      );
    }),
  );
export const searchHelpFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ query: z.string().trim().max(500) }).strict())
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("./ai/policy.server");
      const { searchHelp } = await import("./support/help.server");
      return searchHelp(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data.query,
      );
    }),
  );
export const saveHelpArticleFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(helpArticleDraftSchema)
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("./ai/policy.server");
      const { saveHelpArticle } = await import("./support/help.server");
      return saveHelpArticle(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data,
      );
    }),
  );
export const listHelpArticlesFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(
    z
      .object({
        cursor: z.string().uuid().optional(),
        limit: z.number().int().min(1).max(50).default(20),
      })
      .strict(),
  )
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("./ai/policy.server");
      const { listHelpArticles } = await import("./support/help.server");
      return listHelpArticles(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        { limit: data.limit, ...(data.cursor ? { cursor: data.cursor } : {}) },
      );
    }),
  );
export const createSupportConversationFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(aiScopeSchema)
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("./ai/policy.server");
      const { createSupportConversation } = await import("./support/conversation.server");
      return createSupportConversation(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data,
      );
    }),
  );
export const sendSupportMessageFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(sendSupportMessageSchema)
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("./ai/policy.server");
      const { sendSupportMessage } = await import("./support/conversation.server");
      return sendSupportMessage(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data,
      );
    }),
  );
export const getSupportConversationFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({ id: z.string().uuid(), before: z.number().int().positive().optional() }).strict(),
  )
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("./ai/policy.server");
      const { getSupportConversation } = await import("./support/conversation.server");
      return getSupportConversation(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data.id,
        data.before,
      );
    }),
  );
export const listSupportConversationsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(
    z
      .object({
        cursor: z.string().uuid().optional(),
        limit: z.number().int().min(1).max(50).default(20),
      })
      .strict(),
  )
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("./ai/policy.server");
      const { listSupportConversations } = await import("./support/conversation.server");
      return listSupportConversations(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        { limit: data.limit, ...(data.cursor ? { cursor: data.cursor } : {}) },
      );
    }),
  );
export const getHelpArticleFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ id: z.string().uuid() }).strict())
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("./ai/policy.server");
      const { getPublishedHelpArticle } = await import("./support/help.server");
      return getPublishedHelpArticle(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data.id,
      );
    }),
  );
export const createSupportTicketFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(ticketRequestSchema)
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("./ai/policy.server");
      const { createSupportTicket } = await import("./support/tickets.server");
      return createSupportTicket(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data,
      );
    }),
  );
export const getSupportTicketFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ id: z.string().uuid() }).strict())
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("./ai/policy.server");
      const { getSupportTicket } = await import("./support/tickets.server");
      return getSupportTicket(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data.id,
      );
    }),
  );
export const listSupportTicketsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(ticketQuerySchema)
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("./ai/policy.server");
      const { listSupportTickets } = await import("./support/tickets.server");
      return listSupportTickets(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data,
      );
    }),
  );
export const replySupportTicketFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(ticketReplySchema)
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("./ai/policy.server");
      const { replySupportTicket } = await import("./support/tickets.server");
      return replySupportTicket(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data,
      );
    }),
  );
export const updateSupportTicketFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(ticketUpdateSchema)
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("./ai/policy.server");
      const { updateSupportTicket } = await import("./support/tickets.server");
      return updateSupportTicket(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data,
      );
    }),
  );
