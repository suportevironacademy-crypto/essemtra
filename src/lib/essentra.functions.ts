import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { apiResult } from "@/lib/ai/errors";
import {
  diaryEntrySchema,
  notificationSchema,
  personalHistorySchema,
  studentDashboardSchema,
  videoProgressSchema,
} from "./essentra/contracts";

// ---------------------------------------------------------------------------
// Student Dashboard (brief item 4)
// ---------------------------------------------------------------------------
export const getEssentraDashboardFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({}).strict())
  .handler(async ({ context }) =>
    apiResult(async () => {
      const userId = context.userId;
      const sb = context.supabase;

      // Active enrollments — the catalog RPC uses academy_course_enrollments
      // (student_user_id), not the legacy academy_enrollments table.
      const { count: enrollmentCount } = await sb
        .from("academy_course_enrollments")
        .select("*", { count: "exact", head: true })
        .eq("student_user_id", userId)
        .eq("status", "active");

      // Completed lessons (distinct lesson_ids with completed_at not null)
      const { data: progressRows } = await sb
        .from("academy_lesson_progress")
        .select("lesson_id")
        .eq("user_id", userId)
        .not("completed_at", "is", null);
      const completedLessons = new Set(progressRows?.map((r) => r.lesson_id) ?? []).size;

      // Total watched seconds + daily streak.
      // academy_lesson_watch / _daily exist in the database (reconcile migration)
      // but not yet in the generated Database types — cast through generic client.
      type WatchRow = { watched_seconds?: number | string };
      const watchClient = sb as unknown as {
        from: (table: string) => {
          select: (cols: string) => {
            eq: (col: string, val: string) => Promise<{ data: WatchRow[] | null; error: { message: string } | null }>;
            gt: (col: string, val: number) => {
              order: (col: string, opts: { ascending: boolean }) => {
                limit: (n: number) => Promise<{ data: WatchRow[] | null; error: { message: string } | null }>;
              };
            };
          };
        };
      };
      const { data: watchRows } = await watchClient
        .from("academy_lesson_watch")
        .select("watched_seconds")
        .eq("user_id", userId);
      const totalWatchedSeconds = (watchRows ?? []).reduce(
        (sum, r) => sum + Number(r.watched_seconds || 0),
        0,
      );

      type DailyRow = { watch_date: string };
      const { data: dailyRows } = (await watchClient
        .from("academy_lesson_watch_daily")
        .select("watch_date")
        .gt("watched_seconds", 0)
        .order("watch_date", { ascending: false })
        .limit(90)) as unknown as { data: DailyRow[] | null };
      let streak = 0;
      if (dailyRows && dailyRows.length > 0) {
        const today = new Date().toISOString().slice(0, 10);
        const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
        const first = dailyRows[0]?.watch_date;
        if (first === today || first === yesterday) {
          streak = 1;
          for (let i = 1; i < dailyRows.length; i++) {
            const prev = new Date(dailyRows[i - 1]!.watch_date);
            const curr = new Date(dailyRows[i]!.watch_date);
            const diffDays = Math.round(
              (prev.getTime() - curr.getTime()) / 86400000,
            );
            if (diffDays === 1) streak++;
            else break;
          }
        }
      }

      // Next lesson: find the first incomplete lesson in an active enrollment
      let nextLesson: z.infer<typeof studentDashboardSchema>["nextLesson"] = null;
      const { data: enrollments } = await sb
        .from("academy_course_enrollments")
        .select("course_id")
        .eq("student_user_id", userId)
        .eq("status", "active")
        .limit(1);
      if (enrollments && enrollments.length > 0) {
        const courseId = enrollments[0]!.course_id;
        const { data: lessons, error: lessonsError } = await sb
          .from("academy_lessons")
          .select("id,title,module_id,position")
          .eq("course_id", courseId)
          .eq("status", "published")
          .order("position", { ascending: true });
        if (!lessonsError && lessons && lessons.length > 0) {
          const completedIds = new Set(progressRows?.map((r) => r.lesson_id) ?? []);
          for (const lesson of lessons) {
            if (!completedIds.has(lesson.id)) {
              nextLesson = {
                lessonId: lesson.id,
                title: lesson.title,
                courseTitle: "",
                moduleId: lesson.module_id,
                position: lesson.position ?? 0,
                duration: 0,
              };
              break;
            }
          }
        }
      }

      // Recent activity (last 30 days of watch data)
      const thirtyDaysAgo = new Date(Date.now() - 30 * 86400000)
        .toISOString()
        .slice(0, 10);
      type RecentRow = { watch_date: string; watched_seconds?: number | string };
      // watchClient chain doesn't expose gte yet — cast through generic client.
      const dailyGte = (
        context.supabase as unknown as {
          from: (t: string) => {
            select: (c: string) => {
              eq: (c: string, v: string) => {
                gte: (c: string, v: string) => {
                  order: (c: string, o: { ascending: boolean }) => {
                    limit: (n: number) => Promise<{ data: RecentRow[] | null; error: { message: string } | null }>;
                  };
                };
              };
            };
          };
        }
      ).from("academy_lesson_watch_daily");
      const { data: recentDaily } = await dailyGte
        .select("watch_date,watched_seconds")
        .eq("user_id", userId)
        .gte("watch_date", thirtyDaysAgo)
        .order("watch_date", { ascending: true })
        .limit(30);
      const recentActivity = (recentDaily ?? []).map((r) => ({
        date: r.watch_date,
        watchedSeconds: Number(r.watched_seconds || 0),
      }));

      return {
        activeEnrollments: enrollmentCount ?? 0,
        completedLessons,
        totalWatchedMinutes: Math.round(totalWatchedSeconds / 60),
        currentStreakDays: streak,
        nextLesson,
        recentActivity,
      } satisfies z.infer<typeof studentDashboardSchema>;
    }),
  );

// ---------------------------------------------------------------------------
// Video Progress — read & save (brief item 27)
// Reuses existing academy_lesson_watch table.
// ---------------------------------------------------------------------------
export const getVideoProgressFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ lessonId: z.string().uuid() }).strict())
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      // academy_lesson_watch exists in the database but not in generated types yet.
      type WatchSingleRow = {
        position: number | string;
        duration: number | string;
        ranges: [number, number][];
        watched_seconds: number | string;
        updated_at: string;
      };
      const watchOne = (
        context.supabase as unknown as {
          from: (t: string) => {
            select: (c: string) => {
              eq: (c: string, v: string) => {
                eq: (c: string, v: string) => {
                  maybeSingle: () => Promise<{
                    data: WatchSingleRow | null;
                    error: { message: string } | null;
                  }>;
                };
              };
            };
          };
        }
      ).from("academy_lesson_watch");
      const { data: row, error } = await watchOne
        .select("position,duration,ranges,watched_seconds,updated_at")
        .eq("user_id", context.userId)
        .eq("lesson_id", data.lessonId)
        .maybeSingle();
      if (error) throw error;
      if (!row)
        return {
          userId: context.userId,
          lessonId: data.lessonId,
          position: 0,
          duration: 0,
          watchedSeconds: 0,
          ranges: [],
          updatedAt: new Date().toISOString(),
          percentComplete: 0,
        } satisfies z.infer<typeof videoProgressSchema>;
      const duration = Number(row.duration || 0);
      const watched = Number(row.watched_seconds || 0);
      return {
        userId: context.userId,
        lessonId: data.lessonId,
        position: Number(row.position || 0),
        duration,
        watchedSeconds: watched,
        ranges: (row.ranges as [number, number][]) ?? [],
        updatedAt: row.updated_at,
        percentComplete:
          duration > 0
            ? Math.min(100, Math.round((watched / duration) * 100))
            : 0,
      } satisfies z.infer<typeof videoProgressSchema>;
    }),
  );

const saveVideoProgressInput = z.object({
  lessonId: z.string().uuid(),
  position: z.number().nonnegative(),
  duration: z.number().nonnegative(),
  watchedSeconds: z.number().nonnegative(),
  ranges: z
    .array(z.tuple([z.number().nonnegative(), z.number().nonnegative()]))
    .max(500),
  version: z.number().int().positive().optional(),
});
export const saveVideoProgressFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(saveVideoProgressInput)
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      // academy_lesson_watch is not in generated types yet — generic upsert.
      const watchUpsert = (
        context.supabase as unknown as {
          from: (t: string) => {
            upsert: (
              row: Record<string, unknown>,
              opts: { onConflict: string },
            ) => Promise<{ error: { message: string } | null }>;
          };
        }
      ).from("academy_lesson_watch");
      const { error } = await watchUpsert.upsert(
        {
          user_id: context.userId,
          lesson_id: data.lessonId,
          position: data.position,
          duration: data.duration,
          watched_seconds: data.watchedSeconds,
          ranges: data.ranges,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id,lesson_id" },
      );
      if (error) throw error;

      // Mark lesson complete via the existing RPC when the unique-watched
      // threshold (90%) is met; the RPC resolves the current lesson version
      // and keeps lesson_progress consistent with the catalog.
      if (data.duration > 0 && data.watchedSeconds / data.duration >= 0.9) {
        const { completeLesson } = await import("./academy/catalog.server");
        const { actorFromContext } = await import("./ai/policy.server");
        const actor = await actorFromContext(context);
        await completeLesson(
          { actor, supabase: context.supabase, execution: { mode: "session" } },
          data.lessonId,
          data.version ?? 1,
        );
      }
      return { ok: true };
    }),
  );

// ---------------------------------------------------------------------------
// Generic access for essentra_* tables not yet present in the generated
// Database types. Row shapes are declared by each function below; RLS on the
// server keeps every row scoped to auth.uid(). Once the migration has run and
// types are regenerated, these casts can be replaced by direct calls.
// ---------------------------------------------------------------------------
export type DbResult<T> = { data: T | null; error: { message: string } | null };

// Supabase Postgrest builder is a dynamic chain. Bracket access on an
// index-signature type satisfies noPropertyAccessFromIndexSignature while
// the public surface (list/upsert/insert/update) stays fully typed.
type QbFn = (...args: unknown[]) => QbChain;
type QbChain = { [method: string]: QbFn };

export function table<T>(sb: unknown, name: string) {
  const client = (sb as { from: (t: string) => QbChain }).from(name);
  const call = (chain: QbChain, method: string, ...args: unknown[]): QbChain =>
    chain[method]!(...args) as QbChain;
  return {
    async list(filters: {
      order?: { col: string; ascending?: boolean };
      limit?: number;
      eq?: Record<string, string>;
      lt?: Record<string, string>;
      isNull?: string;
    }): Promise<DbResult<T[]>> {
      let q: QbChain = call(client, "select", "*");
      for (const [col, val] of Object.entries(filters.eq ?? {})) q = call(q, "eq", col, val);
      if (filters.isNull) q = call(q, "is", filters.isNull, null);
      if (filters.lt) {
        for (const [col, val] of Object.entries(filters.lt)) q = call(q, "lt", col, val);
      }
      if (filters.order)
        q = call(q, "order", filters.order.col, {
          ascending: filters.order.ascending ?? true,
        });
      if (filters.limit !== undefined) q = call(q, "limit", filters.limit);
      return q as unknown as Promise<DbResult<T[]>>;
    },
    async upsert(row: Record<string, unknown>, onConflict?: string): Promise<DbResult<T>> {
      const q = call(client, "upsert", row, onConflict ? { onConflict } : undefined);
      const sel = call(q, "select");
      return call(sel, "single") as unknown as Promise<DbResult<T>>;
    },
    async insert(row: Record<string, unknown>): Promise<DbResult<T>> {
      const q = call(client, "insert", row);
      const sel = call(q, "select");
      return call(sel, "single") as unknown as Promise<DbResult<T>>;
    },
    async update(
      row: Record<string, unknown>,
      eq: Record<string, string>,
    ): Promise<{ error: { message: string } | null }> {
      let chain: QbChain = call(client, "update", row);
      for (const [col, val] of Object.entries(eq)) chain = call(chain, "eq", col, val);
      return chain as unknown as Promise<{ error: { message: string } | null }>;
    },
    async delete(eq: Record<string, string>): Promise<{ error: { message: string } | null }> {
      let chain: QbChain = call(client, "delete");
      for (const [col, val] of Object.entries(eq)) chain = call(chain, "eq", col, val);
      return chain as unknown as Promise<{ error: { message: string } | null }>;
    },
  };
}

// ---------------------------------------------------------------------------
// Diary CRUD (brief items 12–14) — private by RLS
// ---------------------------------------------------------------------------
type DiaryRow = {
  id: string;
  user_id: string;
  entry_date: string;
  mood: string | null;
  thoughts: string | null;
  events: string | null;
  reflections: string | null;
  learnings: string | null;
  goals: string[] | null;
  created_at: string;
  updated_at: string;
};
const toDiary = (r: DiaryRow) => ({
  id: r.id,
  userId: r.user_id,
  entryDate: r.entry_date,
  mood: r.mood as z.infer<typeof diaryEntrySchema>["mood"],
  thoughts: r.thoughts,
  events: r.events,
  reflections: r.reflections,
  learnings: r.learnings,
  goals: r.goals,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export const listDiaryEntriesFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      limit: z.number().int().min(1).max(100).default(30),
      cursor: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    }),
  )
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { data: rows, error } = await table<DiaryRow>(
        context.supabase,
        "essentra_diary_entries",
      ).list({
        eq: { user_id: context.userId },
        order: { col: "entry_date", ascending: false },
        limit: data.limit,
        ...(data.cursor ? { lt: { entry_date: data.cursor } } : {}),
      });
      if (error) throw error;
      return (rows ?? []).map(toDiary);
    }),
  );

const upsertDiaryInput = diaryEntrySchema
  .omit({ id: true, userId: true, createdAt: true, updatedAt: true })
  .extend({ id: z.string().uuid().optional() });
export const upsertDiaryEntryFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(upsertDiaryInput)
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { data: result, error } = await table<DiaryRow>(
        context.supabase,
        "essentra_diary_entries",
      ).upsert(
        {
          ...(data.id ? { id: data.id } : {}),
          user_id: context.userId,
          entry_date: data.entryDate,
          mood: data.mood,
          thoughts: data.thoughts,
          events: data.events,
          reflections: data.reflections,
          learnings: data.learnings,
          goals: data.goals,
          updated_at: new Date().toISOString(),
        },
        "user_id,entry_date",
      );
      if (error) throw error;
      if (!result) throw new Error("Não foi possível salvar o registro do diário.");
      return toDiary(result);
    }),
  );

export const deleteDiaryEntryFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ id: z.string().uuid() }).strict())
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { error } = await table<DiaryRow>(
        context.supabase,
        "essentra_diary_entries",
      ).delete({ id: data.id, user_id: context.userId });
      if (error) throw error;
      return { ok: true };
    }),
  );

// ---------------------------------------------------------------------------
// Personal History CRUD (brief item 16) — private by RLS
// ---------------------------------------------------------------------------
type HistoryRow = {
  id: string;
  user_id: string;
  event_date: string | null;
  title: string;
  description: string | null;
  category: string | null;
  created_at: string;
  updated_at: string;
};
const toHistory = (r: HistoryRow) => ({
  id: r.id,
  userId: r.user_id,
  eventDate: r.event_date,
  title: r.title,
  description: r.description,
  category: r.category as z.infer<typeof personalHistorySchema>["category"],
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export const listPersonalHistoryFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({}).strict())
  .handler(async ({ context }) =>
    apiResult(async () => {
      const { data: rows, error } = await table<HistoryRow>(
        context.supabase,
        "essentra_personal_history",
      ).list({
        eq: { user_id: context.userId },
        order: { col: "event_date", ascending: true },
        limit: 500,
      });
      if (error) throw error;
      return (rows ?? []).map(toHistory);
    }),
  );

const upsertHistoryInput = personalHistorySchema
  .omit({ id: true, userId: true, createdAt: true, updatedAt: true })
  .extend({ id: z.string().uuid().optional() });
export const upsertPersonalHistoryFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(upsertHistoryInput)
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { data: result, error } = await table<HistoryRow>(
        context.supabase,
        "essentra_personal_history",
      ).upsert({
        ...(data.id ? { id: data.id } : {}),
        user_id: context.userId,
        event_date: data.eventDate,
        title: data.title,
        description: data.description,
        category: data.category,
        updated_at: new Date().toISOString(),
      });
      if (error) throw error;
      if (!result) throw new Error("Não foi possível salvar o registro.");
      return toHistory(result);
    }),
  );

export const deletePersonalHistoryFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ id: z.string().uuid() }).strict())
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { error } = await table<HistoryRow>(
        context.supabase,
        "essentra_personal_history",
      ).delete({ id: data.id, user_id: context.userId });
      if (error) throw error;
      return { ok: true };
    }),
  );

// ---------------------------------------------------------------------------
// Notifications (brief item 22)
// ---------------------------------------------------------------------------
type NotificationRow = {
  id: string;
  user_id: string;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  read_at: string | null;
  created_at: string;
};

export const listNotificationsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ unreadOnly: z.boolean().default(false) }).strict())
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { data: rows, error } = await table<NotificationRow>(
        context.supabase,
        "essentra_notifications",
      ).list({
        eq: { user_id: context.userId },
        order: { col: "created_at", ascending: false },
        limit: 50,
        ...(data.unreadOnly ? { isNull: "read_at" } : {}),
      });
      if (error) throw error;
      return (rows ?? []).map((r) => ({
        id: r.id,
        userId: r.user_id,
        type: r.type as z.infer<typeof notificationSchema>["type"],
        title: r.title,
        body: r.body,
        link: r.link,
        readAt: r.read_at,
        createdAt: r.created_at,
      }));
    }),
  );

export const markNotificationReadFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ id: z.string().uuid() }).strict())
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { error } = await table<NotificationRow>(
        context.supabase,
        "essentra_notifications",
      ).update({ read_at: new Date().toISOString() }, {
        id: data.id,
        user_id: context.userId,
      });
      if (error) throw error;
      return { ok: true };
    }),
  );
// ---------------------------------------------------------------------------
// Journey — 30-day plan (brief item 10). Days are admin-configured per course;
// students mark activities complete. Completions are RLS-scoped per user.
// ---------------------------------------------------------------------------
import { journeyDaySchema } from "./essentra/contracts";

type JourneyDayRow = {
  id: string;
  course_id: string;
  day_number: number;
  title: string;
  lesson_id: string | null;
  exercise_id: string | null;
  reflection_prompt: string | null;
  audio_url: string | null;
  activity_text: string | null;
  goal_text: string | null;
  release_mode: string;
  created_at: string;
};
type JourneyCompletionRow = {
  id: string;
  user_id: string;
  journey_day_id: string;
  completed_at: string;
};

export type JourneyDayView = {
  id: string;
  dayNumber: number;
  title: string;
  lessonId: string | null;
  reflectionPrompt: string | null;
  audioUrl: string | null;
  activityText: string | null;
  goalText: string | null;
  releaseMode: string;
  completed: boolean;
};

export const listJourneyDaysFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ courseId: z.string().uuid().optional() }).strict())
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const days = await table<JourneyDayRow>(context.supabase, "essentra_journey_days").list({
        ...(data.courseId ? { eq: { course_id: data.courseId } } : {}),
        order: { col: "day_number", ascending: true },
        limit: 90,
      });
      if (days.error) throw days.error;
      const completions = await table<JourneyCompletionRow>(
        context.supabase,
        "essentra_journey_activity_completions",
      ).list({ eq: { user_id: context.userId }, limit: 200 });
      if (completions.error) throw completions.error;
      const completedIds = new Set((completions.data ?? []).map((c) => c.journey_day_id));
      return (days.data ?? []).map((d) => ({
        id: d.id,
        dayNumber: d.day_number,
        title: d.title,
        lessonId: d.lesson_id,
        reflectionPrompt: d.reflection_prompt,
        audioUrl: d.audio_url,
        activityText: d.activity_text,
        goalText: d.goal_text,
        releaseMode: d.release_mode,
        completed: completedIds.has(d.id),
      })) satisfies JourneyDayView[];
    }),
  );

export const toggleJourneyDayFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ dayId: z.string().uuid() }).strict())
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const existing = await table<JourneyCompletionRow>(
        context.supabase,
        "essentra_journey_activity_completions",
      ).list({
        eq: { user_id: context.userId, journey_day_id: data.dayId },
        limit: 1,
      });
      if (existing.error) throw existing.error;
      if ((existing.data ?? []).length > 0) {
        const { error } = await table<JourneyCompletionRow>(
          context.supabase,
          "essentra_journey_activity_completions",
        ).delete({ user_id: context.userId, journey_day_id: data.dayId });
        if (error) throw error;
        return { completed: false };
      }
      const { error } = await table<JourneyCompletionRow>(
        context.supabase,
        "essentra_journey_activity_completions",
      ).insert({ user_id: context.userId, journey_day_id: data.dayId });
      if (error) throw error;
      return { completed: true };
    }),
  );

// ---------------------------------------------------------------------------
// Live classes — brief item 13. States derived from lesson.startsAt/endedAt:
// scheduled → live (within window) → ended. Reminders via essentra_live_class_reminders.
// ---------------------------------------------------------------------------
export type LiveClassView = {
  lessonId: string;
  title: string;
  courseTitle: string;
  startsAt: string | null;
  endedAt: string | null;
  state: "scheduled" | "live" | "ended" | "unavailable";
  reminderSet: boolean;
  joinUrl: string | null;
};

export const listLiveClassesFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({}).strict())
  .handler(async ({ context }) =>
    apiResult(async () => {
      const sb = context.supabase;
      // Live lessons from the academy catalog (published, kind=live)
      const { data: lessons, error } = await sb
        .from("academy_lessons")
        .select("id,title,course_id,kind,status,starts_at,ended_at,video_url")
        .eq("kind", "live")
        .eq("status", "published")
        .order("starts_at", { ascending: true })
        .limit(50);
      if (error) throw error;
      const rows = lessons ?? [];
      if (!rows.length) return [] satisfies LiveClassView[];

      // Course titles
      const courseIds = [...new Set(rows.map((r) => r.course_id))].filter(Boolean) as string[];
      const { data: courses } = await sb
        .from("academy_courses")
        .select("id,title")
        .in("id", courseIds);
      const courseMap = new Map((courses ?? []).map((c) => [c.id, c.title]));

      // Reminders for this user
      const reminders = await table<{ lesson_id: string }>(
        sb,
        "essentra_live_class_reminders",
      ).list({ eq: { user_id: context.userId }, limit: 100 });
      const reminderSet = new Set((reminders.data ?? []).map((r) => r.lesson_id));

      const now = Date.now();
      const LIVE_WINDOW_MS = 2 * 60 * 60 * 1000; // 2h window after start
      return rows.map((row) => {
        const start = row.starts_at ? Date.parse(row.starts_at) : null;
        const end = row.ended_at ? Date.parse(row.ended_at) : null;
        let state: LiveClassView["state"] = "scheduled";
        if (end) state = "ended";
        else if (start && now >= start && now <= start + LIVE_WINDOW_MS) state = "live";
        else if (start && now > start + LIVE_WINDOW_MS) state = "ended";
        return {
          lessonId: row.id,
          title: row.title,
          courseTitle: courseMap.get(row.course_id) ?? "",
          startsAt: row.starts_at,
          endedAt: row.ended_at,
          state,
          reminderSet: reminderSet.has(row.id),
          joinUrl: row.video_url,
        } satisfies LiveClassView;
      });
    }),
  );

export const toggleLiveReminderFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({ lessonId: z.string().uuid() }).strict())
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const existing = await table<{ lesson_id: string }>(
        context.supabase,
        "essentra_live_class_reminders",
      ).list({
        eq: { user_id: context.userId, lesson_id: data.lessonId },
        limit: 1,
      });
      if (existing.error) throw existing.error;
      if ((existing.data ?? []).length > 0) {
        const { error } = await table<{ lesson_id: string }>(
          context.supabase,
          "essentra_live_class_reminders",
        ).delete({ user_id: context.userId, lesson_id: data.lessonId });
        if (error) throw error;
        return { reminderSet: false };
      }
      const { error } = await table<{ lesson_id: string }>(
        context.supabase,
        "essentra_live_class_reminders",
      ).insert({ user_id: context.userId, lesson_id: data.lessonId });
      if (error) throw error;
      return { reminderSet: true };
    }),
  );

// ---------------------------------------------------------------------------
// Appearance settings — brief items 2 & 26. Brand images (lion card, hero
// banner, module covers) stored in essentra_platform_settings under key
// "appearance". Readable by any signed-in user; writable by admins only (RLS).
// ---------------------------------------------------------------------------
export type EssentraAppearance = {
  lionCardUrl: string | null;
  heroBannerUrl: string | null;
  moduleCovers: Record<string, string>; // moduleId -> public URL
};

const appearanceDefaults: EssentraAppearance = {
  lionCardUrl: null,
  heroBannerUrl: null,
  moduleCovers: {},
};

export const getAppearanceFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator(z.object({}).strict())
  .handler(async ({ context }) =>
    apiResult(async () => {
      const rows = await table<{ value: Partial<EssentraAppearance> }>(
        context.supabase,
        "essentra_platform_settings",
      ).list({ eq: { key: "appearance" }, limit: 1 });
      if (rows.error) throw rows.error;
      const value = rows.data?.[0]?.value ?? {};
      return {
        lionCardUrl: value.lionCardUrl ?? null,
        heroBannerUrl: value.heroBannerUrl ?? null,
        moduleCovers: value.moduleCovers ?? {},
      } satisfies EssentraAppearance;
    }),
  );

const appearanceInput = z
  .object({
    lionCardUrl: z.string().url().nullable(),
    heroBannerUrl: z.string().url().nullable(),
    moduleCovers: z.record(z.string(), z.string().url()),
  })
  .strict();

export const saveAppearanceFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(appearanceInput)
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      // Admin check via RLS: the upsert fails for non-admins.
      const { error } = await table<{ key: string }>(
        context.supabase,
        "essentra_platform_settings",
      ).upsert({
        key: "appearance",
        value: data,
        updated_by: context.userId,
      });
      if (error) throw error;
      return { ok: true };
    }),
  );

/**
 * Upload a brand image to the essentra-media bucket (admin only via RLS) and
 * return its public URL. Client passes a File; size/type validated here.
 */
export const uploadBrandImageFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      fileName: z.string().min(1).max(200),
      mimeType: z.enum(["image/jpeg", "image/png", "image/webp"]),
      sizeBytes: z.number().int().min(1).max(5 * 1024 * 1024),
    }),
  )
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      // The client uploads via the public supabase client (storage.from(...));
      // this function just validates and returns the target path + guidance.
      const ext = data.mimeType === "image/png" ? "png" : data.mimeType === "image/webp" ? "webp" : "jpg";
      const path = `${crypto.randomUUID()}.${ext}`;
      return { bucket: "essentra-media", path };
    }),
  );
