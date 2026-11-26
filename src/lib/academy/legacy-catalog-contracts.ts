import { z } from "zod";
export const legacyCatalogQuerySchema = z
  .object({
    kind: z.enum([
      "courses",
      "lessons",
      "materials",
      "plans",
      "certificates",
      "enrollments",
      "rooms",
      "progress",
    ]),
    courseId: z.string().uuid().optional(),
    cursor: z.string().min(1).max(100).optional(),
    limit: z.number().int().min(1).max(100).default(20),
  })
  .strict();
export type LegacyCatalogQuery = z.infer<typeof legacyCatalogQuerySchema>;
export type LegacyCatalogItem = {
  id: string;
  title: string;
  kind: LegacyCatalogQuery["kind"];
  version: string;
  description: string | null;
  needsRegularization: boolean;
  completedAt: string | null;
  courseId: string | null;
};
export type LegacyRecord = LegacyCatalogItem & {
  language: string | null;
  level: string | null;
  body: string | null;
  transcript: string | null;
  videoUrl: string | null;
  url: string | null;
  published: boolean;
};
export type LegacyRoom = LegacyCatalogItem & {
  lessonId: string | null;
  teacher: string | null;
  dateLabel: string | null;
  time: string | null;
  language: string | null;
  level: string | null;
  live: boolean;
  closed: boolean;
  meetingUrl: string | null;
  transcript: string | null;
  recordingStatus: string | null;
};
