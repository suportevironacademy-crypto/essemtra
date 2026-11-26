import { z } from "zod";
import { generationSourceSchema } from "@/lib/academy/contracts";
export const contentIndexRequestSchema = z
  .object({ courseId: z.string().uuid(), embeddingConfigVersion: z.number().int().positive() })
  .strict();
export const contentIndexPayloadSchema = contentIndexRequestSchema
  .extend({ fingerprint: z.string().regex(/^[a-f0-9]{64}$/) })
  .strict();
export const searchLessonsSchema = z
  .object({
    query: z.string().trim().min(1).max(2000),
    courseId: z.string().uuid().optional(),
    limit: z.number().int().min(1).max(20).default(10),
  })
  .strict();
export const searchHitSchema = z
  .object({
    lessonId: z.string().uuid(),
    courseId: z.string().uuid(),
    title: z.string(),
    reason: z.string(),
    sourceIds: z.array(z.string()).min(1).max(20),
    url: z.string().regex(/^\/aula\/[0-9a-f-]{36}$/),
    score: z.number().finite().min(-1).max(1),
  })
  .strict();
export type SearchHit = z.infer<typeof searchHitSchema>;
export const contentIndexSchema = z
  .object({
    id: z.string().uuid(),
    job_id: z.string().uuid(),
    course_id: z.string().uuid(),
    config_version: z.number().int().positive(),
    provider: z.enum(["openai", "vercel", "lovable"]),
    model: z.string(),
    dimension: z.number().int().min(1).max(16000),
    fingerprint: z.string(),
    expected_chunks: z.number().int().positive(),
    status: z.enum(["building", "ready"]),
    active: z.boolean(),
  })
  .strip();
export type ContentIndex = z.infer<typeof contentIndexSchema>;
export const contentIndexPlanSchema = z
  .object({
    sources: z.array(generationSourceSchema).min(1).max(1000),
    chunks: z
      .array(
        z
          .object({
            key: z.string().regex(/^[a-f0-9]{64}$/),
            sourceId: z.string(),
            text: z.string().min(1).max(1200),
          })
          .strict(),
      )
      .min(1)
      .max(20000),
  })
  .strict();
