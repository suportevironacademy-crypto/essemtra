import { z } from "zod";

const id = z.string().uuid();
const text = z.string().trim().min(1).max(300);
const nullableDate = z.string().datetime({ offset: true }).nullable();
export const courseSchema = z
  .object({
    id,
    slug: z
      .string()
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
      .max(100),
    title: text,
    language: text,
    level: text,
    description: z.string().max(20000),
    status: z.enum(["draft", "published", "archived"]),
    revision: z.number().int().positive(),
  })
  .strict();
export const moduleSchema = z
  .object({
    id,
    courseId: id,
    title: text,
    position: z.number().int().min(0),
    revision: z.number().int().positive(),
  })
  .strict();
export const lessonSchema = z
  .object({
    id,
    courseId: id,
    moduleId: id,
    classId: id.nullable(),
    teacherUserId: id.nullable(),
    kind: z.enum(["recorded", "live"]),
    title: text,
    body: z.string().max(300000),
    transcript: z.string().max(300000),
    videoUrl: z
      .string()
      .url()
      .refine((url) => new URL(url).protocol === "https:")
      .nullable(),
    version: z.number().int().positive(),
    status: z.enum(["draft", "published", "archived"]),
    startsAt: nullableDate,
    endedAt: nullableDate,
    roomId: z.string().max(100).nullable(),
    position: z.number().int().min(0),
  })
  .strict();
export const materialSchema = z
  .object({
    id,
    lessonId: id,
    lessonVersion: z.number().int().positive(),
    storagePath: z.string().max(500).nullable(),
    mimeType: z.string().max(100),
    sizeBytes: z
      .number()
      .int()
      .min(0)
      .max(20 * 1024 * 1024),
    contentHash: z.string().max(128).nullable(),
    extractionStatus: z.enum(["pending", "processing", "ready", "needs_content", "failed"]),
  })
  .strict();
export const classSchema = z
  .object({
    id,
    courseId: id,
    title: text,
    status: z.enum(["active", "closed"]),
    revision: z.number().int().positive(),
  })
  .strict();
export const assignmentSchema = z
  .object({
    id,
    courseId: id,
    classId: id.nullable(),
    teacherUserId: id,
    active: z.boolean(),
    revision: z.number().int().positive().default(1),
  })
  .strict();
export const planSchema = z
  .object({
    id,
    title: text,
    description: z.string().max(10000),
    priceCents: z.number().int().nonnegative().nullable(),
    currency: z.string().regex(/^[A-Z]{3}$/),
    active: z.boolean(),
    revision: z.number().int().positive(),
  })
  .strict();
export const enrollmentSchema = z
  .object({
    id,
    studentUserId: id,
    courseId: id,
    classId: id.nullable(),
    planId: id.nullable(),
    status: z.enum(["active", "suspended", "ended"]),
    startsAt: nullableDate,
    endsAt: nullableDate,
    revision: z.number().int().positive(),
  })
  .strict();
export type CourseRecord = z.infer<typeof courseSchema>;
export type CourseModule = z.infer<typeof moduleSchema>;
export type LessonDetails = z.infer<typeof lessonSchema>;
export type MaterialRecord = z.infer<typeof materialSchema>;
export type Enrollment = z.infer<typeof enrollmentSchema>;
export type LessonProgress = {
  userId: string;
  lessonId: string;
  version: number;
  startedAt: string;
  completedAt: string | null;
};
export type AcademyPerson = {
  userId: string;
  displayName: string;
  roles: ("aluno" | "professor" | "admin")[];
};
export type CourseRosterPage = {
  people: { userId: string; displayName: string }[];
  nextCursor: string | null;
};
export const generationSourceSchema = z
  .object({
    id: z.string().min(1).max(200),
    lessonId: id,
    lessonVersion: z.number().int().positive(),
    materialId: id.nullable(),
    page: z.number().int().positive().nullable(),
    text: z
      .string()
      .min(1)
      .max(300000)
      .refine((value) => value.trim().length > 0),
    contentHash: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict();
export type GenerationSource = z.infer<typeof generationSourceSchema>;
export type SourceChunk = GenerationSource;
export const materialUploadSchema = z
  .object({
    lessonId: z.string().uuid(),
    mimeType: z.enum(["application/pdf", "text/plain"]),
    sizeBytes: z
      .number()
      .int()
      .min(1)
      .max(20 * 1024 * 1024),
  })
  .strict();
export type CatalogRecord =
  | CourseRecord
  | CourseModule
  | LessonDetails
  | MaterialRecord
  | Enrollment
  | z.infer<typeof classSchema>
  | z.infer<typeof assignmentSchema>
  | z.infer<typeof planSchema>;
export const catalogCommandSchema = z.discriminatedUnion("entity", [
  z
    .object({
      entity: z.literal("course"),
      record: courseSchema,
      expectedRevision: z.number().int().nonnegative(),
    })
    .strict(),
  z
    .object({
      entity: z.literal("module"),
      record: moduleSchema,
      expectedRevision: z.number().int().nonnegative(),
    })
    .strict(),
  z
    .object({
      entity: z.literal("lesson"),
      record: lessonSchema,
      expectedRevision: z.number().int().nonnegative(),
    })
    .strict(),
  z
    .object({
      entity: z.literal("material"),
      record: materialSchema,
      expectedRevision: z.number().int().nonnegative(),
    })
    .strict(),
  z
    .object({
      entity: z.literal("class"),
      record: classSchema,
      expectedRevision: z.number().int().nonnegative(),
    })
    .strict(),
  z
    .object({
      entity: z.literal("assignment"),
      record: assignmentSchema,
      expectedRevision: z.number().int().nonnegative(),
    })
    .strict(),
  z
    .object({
      entity: z.literal("enrollment"),
      record: enrollmentSchema,
      expectedRevision: z.number().int().nonnegative(),
    })
    .strict(),
  z
    .object({
      entity: z.literal("plan"),
      record: planSchema,
      expectedRevision: z.number().int().nonnegative(),
    })
    .strict(),
]);
export type CatalogCommand = z.infer<typeof catalogCommandSchema>;
export type CatalogPage = {
  courses: CourseRecord[];
  modules: CourseModule[];
  lessons: LessonDetails[];
  materials: MaterialRecord[];
  classes: z.infer<typeof classSchema>[];
  assignments: z.infer<typeof assignmentSchema>[];
  enrollments: Enrollment[];
  plans: z.infer<typeof planSchema>[];
  progress: LessonProgress[];
  nextCursor: string | null;
};
