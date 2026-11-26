import { z } from "zod";
import type { AiAssessment, Publication } from "@/components/vyron/assessment-model";

export const publicQuestionSchema = z
  .object({
    id: z.string().min(1),
    q: z.string(),
    options: z.array(z.string()),
    points: z.number().positive(),
    kind: z.enum(["multiple_choice", "true_false", "short_answer", "essay"]),
  })
  .strict();
export type PublicQuestion = z.infer<typeof publicQuestionSchema>;
export const publicPublicationSchema = z
  .object({
    availableAt: z.string(),
    dueAt: z.string(),
    duration: z.number().positive(),
    attempts: z.number().int().positive(),
    showGrade: z.boolean(),
  })
  .strict();
export const publicAssessmentSchema = z
  .object({
    id: z.string(),
    versionId: z.string().uuid(),
    courseId: z.string().uuid().nullable(),
    classId: z.string().uuid().nullable(),
    lessonIds: z.array(z.string().uuid()),
    lang: z.string(),
    level: z.string(),
    theme: z.string(),
    title: z.string(),
    instructions: z.string(),
    kind: z.string(),
    type: z.string(),
    professor: z.string(),
    published: z.literal(true),
    createdAt: z.number(),
    questions: z.array(publicQuestionSchema),
    publication: publicPublicationSchema.optional(),
  })
  .strict();
export type PublicAssessment = z.infer<typeof publicAssessmentSchema>;
export type PublicPublication = Pick<
  Publication,
  "availableAt" | "dueAt" | "duration" | "attempts" | "showGrade"
>;
export type LegacyAttemptRow = {
  id: string;
  key: string;
  assessmentId: string;
  seq: number;
  responses: Record<number, string>;
  startedAt: number;
  finishedAt: number | null;
  score: number | null;
  earned: number | null;
  pending: boolean | null;
  feedback: string | null;
};
export const legacyAttemptSchema = z
  .object({
    id: z.string().uuid(),
    key: z.string(),
    assessmentId: z.string(),
    seq: z.number().int(),
    responses: z.record(z.string()),
    startedAt: z.number(),
    finishedAt: z.number().nullable(),
    score: z.number().nullable(),
    earned: z.number().nullable(),
    pending: z.boolean().nullable(),
    feedback: z.string().nullable(),
  })
  .strict();

export function toPublicAssessment(legacy: AiAssessment, versionId: string): PublicAssessment {
  const p = legacy.publication;
  return publicAssessmentSchema.parse({
    id: legacy.id,
    versionId,
    courseId: legacy.courseId ?? null,
    classId: legacy.classId ?? null,
    lessonIds: legacy.lessonIds ?? [],
    lang: legacy.lang,
    level: legacy.level,
    theme: legacy.theme,
    title: legacy.title ?? "",
    instructions: legacy.instructions ?? "",
    kind: legacy.kind ?? "Avaliação",
    type: legacy.type,
    professor: legacy.professor ?? "",
    published: true,
    createdAt: legacy.createdAt,
    questions: legacy.questions.map((question, index) => ({
      id: question.id || `${legacy.id}:q:${index + 1}`,
      q: question.q,
      options: [...question.options],
      points: question.points ?? 1,
      kind:
        question.options.length === 0
          ? "essay"
          : question.options.length === 2 &&
              question.options.includes("Verdadeiro") &&
              question.options.includes("Falso")
            ? "true_false"
            : "multiple_choice",
    })),
    ...(p
      ? {
          publication: {
            availableAt: p.availableAt,
            dueAt: p.dueAt,
            duration: p.duration,
            attempts: p.attempts,
            showGrade: p.showGrade,
          },
        }
      : {}),
  });
}
