import { z } from "zod";
import { aiErrorCodeSchema, aiScopeSchema } from "@/lib/ai/contracts";
export const domainEventSchema = z
  .object({
    id: z.string().uuid(),
    type: z.enum(["lesson_published", "live_lesson_ended", "attempt_submitted"]),
    actor_id: z.string().uuid(),
    responsible_id: z.string().uuid(),
    entity_id: z.string().uuid(),
    entity_version: z.number().int().positive(),
    scope: aiScopeSchema,
    config_version: z.number().int().positive(),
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
    error_code: aiErrorCodeSchema.nullable(),
    job_id: z.string().uuid().nullable(),
    run_id: z.string().nullable(),
    attempt_count: z.number().int().min(0).max(3),
    created_at: z.string(),
    finished_at: z.string().nullable(),
  })
  .strip();
export type DomainEvent = z.infer<typeof domainEventSchema>;
export const lessonTransitionSchema = z
  .object({ lessonId: z.string().uuid(), expectedVersion: z.number().int().positive() })
  .strict();
