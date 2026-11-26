// Server functions for the VYRON platform database (Supabase).
// Account identity is validated by middleware; ordinary reads/writes use RLS.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { AiAssessment } from "@/components/vyron/assessment-model";
import type { LegacyAttemptRow, PublicAssessment } from "@/lib/assessments/public-view";
import type { AiPolicyContext } from "@/lib/ai/contracts";
import { AiError } from "@/lib/ai/errors";
import { legacyAttemptWriteSchema } from "./assessments/contracts";

export type StudentRow = {
  id: string;
  name: string;
  course: string;
  level: string;
  pct: number;
  avg: number;
  freq: number;
};
export type RoomRow = {
  id: string;
  lang: string;
  level: string;
  theme: string;
  desc: string;
  prof: string;
  date: string;
  time: string;
  seats: number;
  capacity: number;
  live: boolean;
  custom: boolean;
  closed: boolean;
  durationMinutes: number;
};
export type AttemptRow = LegacyAttemptRow;

export type PlatformData = {
  students: StudentRow[];
  legacyStudents: StudentRow[];
  rooms: RoomRow[];
  assessments: AiAssessment[];
  publicAssessments: PublicAssessment[];
  attempts: AttemptRow[];
  bookings: string[];
};
const domainContext = (context: {
  userId: string;
  supabase: AiPolicyContext["supabase"];
}): AiPolicyContext => ({
  actor: { userId: context.userId, roles: [] },
  supabase: context.supabase,
  execution: { mode: "session" },
});
const operationError = (error: unknown) =>
  error instanceof AiError
    ? error.message
    : "Não foi possível concluir a operação. Tente novamente.";

const roomSchema = z.object({
  id: z.string().min(1).max(40),
  lang: z.string().min(1).max(40),
  level: z.string().min(1).max(40),
  theme: z.string().max(120).default(""),
  desc: z.string().max(200).default(""),
  prof: z.string().min(1).max(80),
  date: z.string().min(1).max(20),
  time: z.string().min(1).max(20),
  capacity: z.number().int().min(1).max(200),
  seats: z.number().int().min(0).default(0),
  live: z.boolean().default(false),
  custom: z.boolean().default(true),
});

const removeRoomInput = z.object({ id: z.string().min(1).max(40) });
const bookRoomInput = z.object({
  roomId: z.string().min(1).max(40),
  studentKey: z.string().min(1).max(100),
});
const removeAssessmentInput = z.object({ id: z.string().min(1).max(100) });
const reviewAttemptInput = z.object({
  assessmentId: z.string().min(1).max(100),
  studentKey: z.string().min(1).max(100),
  seq: z.number().int().min(0).max(100),
  score: z.number().finite().min(0).max(10),
  feedback: z.string().max(4000),
});

export const getPlatform = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<PlatformData> => {
    const supabaseAdmin = context.supabase;
    const { getLegacyAttempts, getStudentAssessments } =
      await import("@/lib/assessments/legacy.server");
    const [students, rooms, assessments, attempts, bookings, publicAssessments] = await Promise.all(
      [
        supabaseAdmin.from("students").select("*").order("name"),
        supabaseAdmin.from("rooms").select("*").order("created_at", { ascending: false }),
        supabaseAdmin.from("assessments").select("*").order("created_at", { ascending: false }),
        getLegacyAttempts(domainContext(context)),
        supabaseAdmin.from("bookings").select("room_id").eq("student_key", context.userId),
        getStudentAssessments(domainContext(context)),
      ],
    );
    const error = students.error ?? rooms.error ?? assessments.error ?? bookings.error;
    if (error) throw new Error("Não foi possível carregar os dados da plataforma.");
    return {
      bookings: (bookings.data ?? []).map((b) => b.room_id),
      students: (students.data ?? []).filter(
        (row) => row.owner_id !== null,
      ) as unknown as StudentRow[],
      legacyStudents: (students.data ?? []).filter(
        (row) => row.owner_id === null,
      ) as unknown as StudentRow[],
      rooms: (rooms.data ?? []).map((r) => ({
        id: r.id,
        lang: r.lang ?? "Inglês",
        level: r.level ?? "Nível 2",
        theme: r.theme ?? "",
        desc: r.descr ?? "",
        prof: r.prof ?? "Prof. VYRON",
        date: r.date_label ?? "Amanhã",
        time: r.time ?? "19:00",
        seats: r.seats ?? 0,
        capacity: r.capacity ?? 20,
        live: r.live ?? false,
        custom: r.custom ?? true,
        closed: r.closed ?? false,
        durationMinutes: r.duration_minutes ?? 60,
      })) as RoomRow[],
      assessments: (assessments.data ?? []).map((a) => a.doc as unknown as AiAssessment),
      publicAssessments,
      attempts,
    };
  });

export const removeRoomFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => removeRoomInput.parse(d))
  .handler(async ({ data, context }) => {
    const supabaseAdmin = context.supabase;
    const { error } = await supabaseAdmin.from("rooms").delete().eq("id", data.id);
    return { ok: !error, error: error?.message };
  });

export const bookRoomFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => bookRoomInput.parse(d))
  .handler(async ({ data, context }) => {
    const supabaseAdmin = context.supabase;
    const sb = supabaseAdmin;
    const existing = await sb
      .from("bookings")
      .select("id")
      .eq("room_id", data.roomId)
      .eq("student_key", context.userId)
      .maybeSingle();
    if (existing.data) {
      const room = await sb.from("rooms").select("seats").eq("id", data.roomId).maybeSingle();
      return { ok: true as const, seats: room.data?.seats ?? null };
    }
    const check = await sb.from("rooms").select("capacity,seats").eq("id", data.roomId).single();
    if (!check.data || check.data.seats >= check.data.capacity)
      return { ok: false as const, error: "Sala sem vagas." };
    const ins = await sb
      .from("bookings")
      .insert({ room_id: data.roomId, student_key: context.userId });
    if (ins.error) return { ok: false as const, error: ins.error.message };
    const room = await sb.from("rooms").select("seats").eq("id", data.roomId).maybeSingle();
    const seats = room.data?.seats ?? 0;
    return { ok: true as const, seats };
  });

export const saveAssessmentFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    (d: unknown) =>
      z
        .object({
          doc: z.object({ id: z.string().min(1).max(100) }).passthrough(),
        })
        .parse(d) as { doc: AiAssessment },
  )
  .handler(async ({ data, context }) => {
    const { saveLegacyAssessment } = await import("@/lib/assessments/legacy.server");
    try {
      const result = await saveLegacyAssessment(domainContext(context), data.doc);
      return { ok: true as const, ...result };
    } catch (error) {
      return { ok: false as const, error: operationError(error) };
    }
  });

export const removeAssessmentFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => removeAssessmentInput.parse(d))
  .handler(async ({ data, context }) => {
    const { removeLegacyAssessment } = await import("@/lib/assessments/legacy.server");
    try {
      await removeLegacyAssessment(domainContext(context), data.id);
      return { ok: true as const };
    } catch (error) {
      return { ok: false as const, error: operationError(error) };
    }
  });

export const saveAttemptFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(legacyAttemptWriteSchema)
  .handler(async ({ data, context }) => {
    const { saveLegacyAttempt } = await import("@/lib/assessments/legacy.server");
    try {
      const attempt = await saveLegacyAttempt(domainContext(context), data);
      return { ok: true as const, attempt };
    } catch (error) {
      return { ok: false as const, error: operationError(error) };
    }
  });

export const reviewAttemptFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => reviewAttemptInput.parse(d))
  .handler(async ({ data, context }) => {
    const { reviewLegacyAttempt } = await import("@/lib/assessments/legacy.server");
    try {
      const attempt = await reviewLegacyAttempt(domainContext(context), data);
      return { ok: true as const, attempt };
    } catch (error) {
      return { ok: false as const, error: operationError(error) };
    }
  });

export const saveRoomFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { room: z.infer<typeof roomSchema> }) => d)
  .handler(async ({ data, context }) => {
    const supabaseAdmin = context.supabase;
    const r = roomSchema.parse(data.room);
    const { error } = await supabaseAdmin.from("rooms").upsert(
      {
        id: r.id,
        owner_id: context.userId,
        lang: r.lang,
        level: r.level,
        theme: r.theme,
        descr: r.desc,
        prof: r.prof,
        date_label: r.date,
        time: r.time,
        seats: r.seats,
        capacity: r.capacity,
        live: r.live,
        custom: r.custom,
      },
      { onConflict: "id" },
    );
    return { ok: !error, error: error?.message };
  });
