import { z } from "zod";
import { aiJobSchema } from "./contracts";
export const activityInputSchema = z
  .object({
    cursor: z.string().max(1000).optional(),
    limit: z.number().int().min(1).max(50).default(20),
  })
  .strict();
export const activityCursorSchema = z
  .object({
    createdAt: z.string().datetime({ offset: true }),
    kind: z.enum(["job", "event", "notification"]),
    id: z.string().uuid(),
  })
  .strict();
const common = { id: z.string().uuid(), createdAt: z.string() };
export const activityItemSchema = z.discriminatedUnion("kind", [
  z.object({ ...common, kind: z.literal("job"), job: aiJobSchema }),
  z.object({
    ...common,
    kind: z.literal("event"),
    event: z.object({
      type: z.enum(["lesson_published", "live_lesson_ended", "attempt_submitted"]),
      status: z.enum([
        "pending",
        "dispatching",
        "dispatched",
        "skipped",
        "needs_content",
        "failed",
        "cancelled",
      ]),
      reason: z.string().nullable(),
      jobId: z.string().uuid().nullable(),
      entityId: z.string().uuid(),
      entityVersion: z.number().int(),
    }),
  }),
  z.object({
    ...common,
    kind: z.literal("notification"),
    notification: z.object({
      id: z.string().uuid(),
      title: z.string(),
      message: z.string(),
      url: z
        .string()
        .regex(/^\/[^/]/)
        .nullable(),
      readAt: z.string().nullable(),
    }),
  }),
]);
export type ActivityItem = z.infer<typeof activityItemSchema>;
export type ActivityPage = {
  items: ActivityItem[];
  nextCursor: string | null;
  unreadCount: number;
};
