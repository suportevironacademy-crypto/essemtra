import { z } from "zod";

const id = z.string().uuid();
const text = z.string().trim().min(1).max(10000);
const nullableDate = z.string().datetime({ offset: true }).nullable();

// --- Emotional Diary ---
export const diaryMoodSchema = z.enum([
  "grata",
  "calma",
  "esperançosa",
  "reflexiva",
  "triste",
  "ansiosa",
  "raiva",
  "cansada",
]);
export type DiaryMood = z.infer<typeof diaryMoodSchema>;

export const diaryEntrySchema = z.object({
  id,
  userId: id,
  entryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  mood: diaryMoodSchema.nullable(),
  thoughts: z.string().max(50000).nullable(),
  events: z.string().max(50000).nullable(),
  reflections: z.string().max(50000).nullable(),
  learnings: z.string().max(50000).nullable(),
  goals: z.array(z.string().max(500)).max(20).nullable(),
  createdAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true }),
});
export type DiaryEntry = z.infer<typeof diaryEntrySchema>;

// --- Journey ---
export const journeyDaySchema = z.object({
  id,
  courseId: id,
  dayNumber: z.number().int().min(1).max(90),
  title: text,
  lessonId: id.nullable(),
  exerciseId: id.nullable(),
  reflectionPrompt: z.string().max(5000).nullable(),
  audioUrl: z.string().url().nullable(),
  activityText: z.string().max(50000).nullable(),
  goalText: z.string().max(5000).nullable(),
  releaseMode: z.enum(["immediate", "progressive"]),
  createdAt: z.string().datetime({ offset: true }),
});
export type JourneyDay = z.infer<typeof journeyDaySchema>;

export const journeyCompletionSchema = z.object({
  id,
  userId: id,
  journeyDayId: id,
  completedAt: z.string().datetime({ offset: true }),
});
export type JourneyCompletion = z.infer<typeof journeyCompletionSchema>;

// --- Personal History ---
export const personalHistoryCategorySchema = z.enum([
  "momento",
  "experiencia",
  "aprendizado",
  "padrao",
  "mudanca",
  "objetivo",
]);
export type PersonalHistoryCategory = z.infer<typeof personalHistoryCategorySchema>;

export const personalHistorySchema = z.object({
  id,
  userId: id,
  eventDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  title: text,
  description: z.string().max(50000).nullable(),
  category: personalHistoryCategorySchema.nullable(),
  createdAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true }),
});
export type PersonalHistoryEvent = z.infer<typeof personalHistorySchema>;

// --- Community ---
export const communityPostSchema = z.object({
  id,
  authorId: id,
  category: z.string().max(100),
  title: z.string().trim().min(1).max(200),
  body: text,
  imageUrls: z.array(z.string().url()).max(10).nullable(),
  pinned: z.boolean(),
  isOfficial: z.boolean(),
  hidden: z.boolean(),
  createdAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true }),
  // Joined fields for display
  authorName: z.string().optional(),
  authorAvatar: z.string().nullable().optional(),
  likeCount: z.number().int().nonnegative().optional(),
  commentCount: z.number().int().nonnegative().optional(),
  likedByMe: z.boolean().optional(),
});
export type CommunityPost = z.infer<typeof communityPostSchema>;

export const communityCommentSchema = z.object({
  id,
  postId: id,
  authorId: id,
  parentCommentId: id.nullable(),
  body: text,
  hidden: z.boolean(),
  createdAt: z.string().datetime({ offset: true }),
  authorName: z.string().optional(),
  authorAvatar: z.string().nullable().optional(),
});
export type CommunityComment = z.infer<typeof communityCommentSchema>;

// --- EVA / AI Knowledge ---
export const evaKnowledgeSchema = z.object({
  id,
  title: text,
  content: text,
  tags: z.array(z.string().max(100)).max(30),
  sourceType: z.enum(["manual", "material", "lesson", "faq"]),
  sourceId: id.nullable(),
  active: z.boolean(),
  createdAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true }),
});
export type EvaKnowledge = z.infer<typeof evaKnowledgeSchema>;

export const evaConversationSchema = z.object({
  id,
  userId: id,
  title: z.string().max(200).nullable(),
  createdAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true }),
});
export type EvaConversation = z.infer<typeof evaConversationSchema>;

// --- Notifications ---
export const notificationTypeSchema = z.enum([
  "new_lesson",
  "new_module",
  "live_reminder",
  "announcement",
  "support_reply",
  "certificate",
  "completion",
  "activity",
]);
export type NotificationType = z.infer<typeof notificationTypeSchema>;

export const notificationSchema = z.object({
  id,
  userId: id,
  type: notificationTypeSchema,
  title: text,
  body: z.string().max(5000).nullable(),
  link: z.string().max(500).nullable(),
  readAt: nullableDate,
  createdAt: z.string().datetime({ offset: true }),
});
export type EssentraNotification = z.infer<typeof notificationSchema>;

// --- Video Tracking (extends existing academy_lesson_watch) ---
export const videoProgressSchema = z.object({
  userId: id,
  lessonId: id,
  position: z.number().nonnegative(),
  duration: z.number().nonnegative(),
  watchedSeconds: z.number().nonnegative(),
  ranges: z.array(z.tuple([z.number().nonnegative(), z.number().nonnegative()])),
  updatedAt: z.string().datetime({ offset: true }),
  percentComplete: z.number().min(0).max(100),
});
export type VideoProgress = z.infer<typeof videoProgressSchema>;

// --- Dashboard Summary ---
export const studentDashboardSchema = z.object({
  activeEnrollments: z.number().int().nonnegative(),
  completedLessons: z.number().int().nonnegative(),
  totalWatchedMinutes: z.number().nonnegative(),
  currentStreakDays: z.number().int().nonnegative(),
  nextLesson: z.object({
    lessonId: id,
    title: text,
    courseTitle: text,
    moduleId: id.nullable(),
    position: z.number().nonnegative(),
    duration: z.number().nonnegative(),
  }).nullable(),
  recentActivity: z.array(z.object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    watchedSeconds: z.number().nonnegative(),
  })).max(30),
});
export type StudentDashboard = z.infer<typeof studentDashboardSchema>;

// --- Platform Settings ---
export const platformSettingsSchema = z.object({
  videoCompletionThreshold: z.number().min(0).max(1),
  maintenanceMode: z.boolean().optional(),
  supportEmail: z.string().email().optional(),
  cvvPhone: z.string().max(20).optional(),
});
export type PlatformSettings = z.infer<typeof platformSettingsSchema>;