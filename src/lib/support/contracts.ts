import { z } from "zod";
import { aiScopeSchema, aiOperationSchema } from "@/lib/ai/contracts";
export function contextSectionSchema<T>(data: z.ZodType<T>) {
  return z.discriminatedUnion("state", [
    z.object({ state: z.literal("available"), data }).strict(),
    z.object({ state: z.literal("not_permitted"), data: z.null() }).strict(),
    z.object({ state: z.literal("not_recorded"), data: z.null() }).strict(),
  ]);
}
export const membershipSectionSchema = contextSectionSchema(
  z.array(
    z
      .object({
        id: z.string().uuid(),
        courseId: z.string().uuid(),
        courseTitle: z.string(),
        classId: z.string().uuid().nullable(),
        status: z.enum(["active", "suspended", "ended"]),
      })
      .strict(),
  ),
);
export const planSectionSchema = contextSectionSchema(
  z.array(
    z
      .object({
        id: z.string().min(1).max(100),
        title: z.string(),
        priceCents: z.number().int().nonnegative().nullable(),
        currency: z.string(),
        active: z.boolean(),
      })
      .strict(),
  ),
);
export const progressSectionSchema = contextSectionSchema(
  z.array(
    z
      .object({
        lessonId: z.string().uuid(),
        version: z.number().int().positive(),
        completedAt: z.string().nullable(),
      })
      .strict(),
  ),
);
export const gradeSectionSchema = contextSectionSchema(
  z
    .object({
      pendingCount: z.number().int().nonnegative(),
      released: z
        .array(
          z
            .object({
              attemptId: z.string().uuid(),
              versionId: z.string().uuid(),
              title: z.string(),
              score: z.number().finite().nonnegative(),
              maxScore: z.number().finite().positive(),
              normalizedScore: z.number().finite().min(0).max(10),
              feedback: z.string(),
              releasedAt: z.string(),
              lessonIds: z.array(z.string().uuid()),
            })
            .strict(),
        )
        .max(20),
    })
    .strict(),
);
export const upcomingSectionSchema = contextSectionSchema(
  z
    .array(
      z
        .object({
          lessonId: z.string().uuid(),
          courseId: z.string().uuid(),
          title: z.string(),
          startsAt: z.string(),
        })
        .strict(),
    )
    .max(10),
);
export const studentContextSchema = z
  .object({
    userId: z.string().uuid(),
    asOf: z.string(),
    configVersion: z.number().int().positive(),
    enrollments: membershipSectionSchema,
    plans: planSectionSchema,
    progress: progressSectionSchema,
    grades: gradeSectionSchema,
    nextLessons: upcomingSectionSchema,
  })
  .strict();
export type StudentContext = z.infer<typeof studentContextSchema>;
export type ContextSectionName = "enrollments" | "plans" | "progress" | "grades" | "nextLessons";
export const helpArticleDraftSchema = z
  .object({
    id: z.string().uuid(),
    revision: z.number().int().nonnegative(),
    slug: z
      .string()
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
      .max(150),
    title: z.string().trim().min(1).max(300),
    body: z.string().trim().min(1).max(40000),
    tags: z.array(z.string().trim().min(1).max(100)).max(20),
    status: z.enum(["draft", "published"]),
  })
  .strict();
export const helpArticleSchema = helpArticleDraftSchema
  .extend({ revision: z.number().int().positive() })
  .strict();
export type HelpArticleDraft = z.infer<typeof helpArticleDraftSchema>;
export type HelpArticle = z.infer<typeof helpArticleSchema>;
export const recommendationRequestSchema = z
  .object({
    query: z.string().trim().min(1).max(2000).optional(),
    attemptId: z.string().uuid().optional(),
  })
  .strict();
export const recommendationSchema = z
  .object({
    lessonId: z.string().uuid(),
    courseId: z.string().uuid(),
    title: z.string(),
    url: z.string().regex(/^\/aula\/[0-9a-f-]{36}$/),
    sourceIds: z.array(z.string()).min(1).max(5),
    reason: z.string(),
    signal: z.enum(["released_result", "progress", "query", "official_content"]),
    evidence: z
      .object({
        releasedResultId: z.string().uuid().optional(),
        score: z.number().finite().nonnegative().optional(),
        maxScore: z.number().finite().positive().optional(),
      })
      .strict(),
  })
  .strict();
export type Recommendation = z.infer<typeof recommendationSchema>;
export const contextSectionNameSchema = z.enum([
  "enrollments",
  "plans",
  "progress",
  "grades",
  "nextLessons",
]);
export const supportConversationSchema = z
  .object({
    id: z.string().uuid(),
    userId: z.string().uuid(),
    scope: aiScopeSchema,
    createdAt: z.string(),
  })
  .strict();
export type SupportConversation = z.infer<typeof supportConversationSchema>;
export const supportSourceSchema = z
  .object({
    referenceId: z.string(),
    title: z.string(),
    excerpt: z.string().max(2000),
    url: z.string().regex(/^\/(?:aula\/[0-9a-f-]{36}|assistente\?helpId=[0-9a-f-]{36})$/),
    operation: aiOperationSchema,
    contentHash: z.string().nullable(),
  })
  .strict();
export const supportFactSchema = z.discriminatedUnion("section", [
  z.object({ section: z.literal("enrollments"), value: membershipSectionSchema }).strict(),
  z.object({ section: z.literal("plans"), value: planSectionSchema }).strict(),
  z.object({ section: z.literal("progress"), value: progressSectionSchema }).strict(),
  z.object({ section: z.literal("grades"), value: gradeSectionSchema }).strict(),
  z.object({ section: z.literal("nextLessons"), value: upcomingSectionSchema }).strict(),
]);
export const supportActionSchema = z
  .object({
    jobId: z.string().uuid(),
    operation: aiOperationSchema,
    status: z.string(),
    url: z.string().regex(/^\/professor\/avaliacoes\?jobId=[0-9a-f-]{36}$/),
    requiresTeacherReview: z.literal(true),
  })
  .strict();
export const supportAnswerSchema = z
  .object({
    sources: z.array(supportSourceSchema).max(5),
    facts: z.array(supportFactSchema).max(5),
    actions: z.array(supportActionSchema).max(5),
    insufficient: z.boolean(),
    offerHuman: z.boolean(),
  })
  .strict();
export type SupportAnswer = z.infer<typeof supportAnswerSchema>;
export const supportMessageSchema = z
  .object({
    id: z.string().uuid(),
    conversationId: z.string().uuid(),
    sequence: z.number().int().positive(),
    role: z.enum(["user", "assistant"]),
    text: z.string(),
    replyToMessageId: z.string().uuid().nullable(),
    sources: z.array(supportSourceSchema),
    facts: z.array(supportFactSchema),
    actions: z.array(supportActionSchema),
    insufficient: z.boolean(),
    offerHuman: z.boolean(),
    createdAt: z.string(),
  })
  .strict();
export type SupportMessage = z.infer<typeof supportMessageSchema>;
export const sendSupportMessageSchema = z
  .object({
    conversationId: z.string().uuid(),
    text: z.string().trim().min(1).max(4000),
    idempotencyKey: z.string().min(8).max(120),
  })
  .strict();
export const supportJobPayloadSchema = z
  .object({ conversationId: z.string().uuid(), messageId: z.string().uuid() })
  .strict();
export const ticketStatusSchema = z.enum(["open", "in_progress", "resolved"]);
export const ticketRequestSchema = z
  .object({
    conversationId: z.string().uuid(),
    subject: z.string().trim().min(3).max(200),
    selectedMessageIds: z
      .array(z.string().uuid())
      .max(20)
      .refine((ids) => new Set(ids).size === ids.length),
    idempotencyKey: z.string().min(8).max(120),
  })
  .strict();
export const ticketUpdateSchema = z
  .object({
    ticketId: z.string().uuid(),
    expectedRevision: z.number().int().positive(),
    status: ticketStatusSchema,
  })
  .strict();
export type TicketUpdate = z.infer<typeof ticketUpdateSchema>;
export const ticketReplySchema = z
  .object({
    ticketId: z.string().uuid(),
    expectedRevision: z.number().int().positive(),
    text: z.string().trim().min(1).max(8000),
  })
  .strict();
export const ticketQuerySchema = z
  .object({
    status: ticketStatusSchema.optional(),
    cursor: z.string().uuid().optional(),
    limit: z.number().int().min(1).max(50),
  })
  .strict();
export const supportTicketSchema = z
  .object({
    id: z.string().uuid(),
    protocol: z.string().regex(/^VYR-\d{4}-\d{8,}$/),
    userId: z.string().uuid(),
    conversationId: z.string().uuid(),
    subject: z.string(),
    summary: z.string(),
    status: ticketStatusSchema,
    revision: z.number().int().positive(),
    sharedMessages: z.array(supportMessageSchema).max(20),
    replies: z
      .array(
        z
          .object({
            id: z.string().uuid(),
            authorId: z.string().uuid(),
            text: z.string(),
            createdAt: z.string(),
          })
          .strict(),
      )
      .max(100),
    createdAt: z.string(),
    updatedAt: z.string(),
  })
  .strict();
export type SupportTicket = z.infer<typeof supportTicketSchema>;
export type TicketPage = { tickets: SupportTicket[]; nextCursor: string | null };
