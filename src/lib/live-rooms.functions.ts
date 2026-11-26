// Painel "Aulas ao vivo" do professor.
// Lê as salas atribuídas ao professor autenticado, com alunos confirmados e
// estado da transmissão. Toda leitura usa o cliente autenticado (RLS), então o
// professor só enxerga as salas das quais é dono.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { apiResult } from "@/lib/ai/errors";

export type LiveStudent = { key: string; name: string };

export type TeacherLiveRoom = {
  id: string;
  lang: string;
  level: string;
  theme: string;
  desc: string;
  prof: string;
  /** AAAA-MM-DD no fuso de Brasília. */
  date: string;
  /** HH:MM no fuso de Brasília. */
  time: string;
  durationMinutes: number;
  seats: number;
  capacity: number;
  live: boolean;
  closed: boolean;
  /** Nome do curso publicado vinculado à sala, quando existir. */
  courseTitle: string | null;
  /** Nome da aula publicada vinculada à sala, quando existir. */
  lessonTitle: string | null;
  /** Alunos com reserva confirmada nesta sala. */
  students: LiveStudent[];
  /** Estado da transmissão registrada, se a sala já iniciou alguma vez. */
  session: {
    id: string;
    status: string;
    startedAt: string | null;
    endedAt: string | null;
    recordingStatus: string;
  } | null;
};

export type TeacherLiveRoomsData = {
  rooms: TeacherLiveRoom[];
  /** Salas visíveis para o professor, para diferenciar "sem salas" de "vazio hoje". */
  teacherName: string;
};

// As colunas de rooms seguem o schema do projeto: date_label/time já vêm em
// horário de Brasília, sem conversão de fuso no cliente.
export const getTeacherLiveRoomsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) =>
    apiResult<TeacherLiveRoomsData>(async () => {
      const supabase = context.supabase;
      const teacherName = (
        await supabase
          .from("profiles")
          .select("display_name")
          .eq("id", context.userId)
          .maybeSingle()
      ).data?.display_name;

      const rooms = await supabase
        .from("rooms")
        .select("*")
        .eq("owner_id", context.userId)
        .order("date_label", { ascending: true })
        .order("time", { ascending: true });
      if (rooms.error) throw new Error("Não foi possível carregar suas salas.");

      const rows = rooms.data ?? [];
      const ids = rows.map((row) => row.id);

      if (!ids.length) return { rooms: [], teacherName: teacherName || "Professor" };

      const bookings = await supabase
        .from("bookings")
        .select("room_id,student_key")
        .in("room_id", ids);
      if (bookings.error) throw new Error("Não foi possível carregar os alunos das salas.");

      const studentKeys = [...new Set((bookings.data ?? []).map((row) => row.student_key))];
      // RLS de profiles só libera a própria conta, admin ou contato autorizado
      // (private.can_message). Para o professor ver todos os matriculados usa-se
      // o cliente privilegiado somente na leitura do nome de exibição.
      const profiles = studentKeys.length
        ? await (async () => {
            const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
            return supabaseAdmin.from("profiles").select("id,display_name").in("id", studentKeys);
          })()
        : { data: [], error: null };
      const nameByKey = new Map(
        (profiles.data ?? []).map((row) => [row.id, row.display_name || "Aluno VYRON"]),
      );

      const sessions = await supabase
        .from("academy_live_sessions")
        .select("id,room_id,status,started_at,ended_at,recording_status")
        .in("room_id", ids);
      const sessionByRoom = new Map((sessions.data ?? []).map((row) => [row.room_id, row]));

      const courseIds = [
        ...new Set(rows.map((row) => row.course_id).filter((id): id is string => Boolean(id))),
      ];
      const lessonIds = [
        ...new Set(rows.map((row) => row.lesson_id).filter((id): id is string => Boolean(id))),
      ];
      const recordIds = [...new Set([...courseIds, ...lessonIds])];
      const records = recordIds.length
        ? await supabase.from("academy_records").select("id,title").in("id", recordIds)
        : { data: [], error: null };
      const titleById = new Map((records.data ?? []).map((row) => [row.id, row.title]));

      const studentsByRoom = new Map<string, LiveStudent[]>();
      for (const row of bookings.data ?? []) {
        const list = studentsByRoom.get(row.room_id) ?? [];
        list.push({
          key: row.student_key,
          name: nameByKey.get(row.student_key) ?? "Aluno VYRON",
        });
        studentsByRoom.set(row.room_id, list);
      }

      return {
        teacherName: teacherName || "Professor",
        rooms: rows.map((row) => {
          const session = sessionByRoom.get(row.id) ?? null;
          return {
            id: row.id,
            lang: row.lang || "Inglês",
            level: row.level || "",
            theme: row.theme ?? "",
            desc: row.descr ?? "",
            prof: row.prof || teacherName || "Professor",
            date: row.date_label ?? "",
            time: row.time ?? "",
            durationMinutes: row.duration_minutes ?? 60,
            seats: row.seats ?? studentsByRoom.get(row.id)?.length ?? 0,
            capacity: row.capacity ?? 20,
            live: row.live ?? false,
            closed: row.closed ?? false,
            courseTitle: row.course_id ? (titleById.get(row.course_id) ?? null) : null,
            lessonTitle: row.lesson_id ? (titleById.get(row.lesson_id) ?? null) : null,
            students: (studentsByRoom.get(row.id) ?? []).sort((a, b) =>
              a.name.localeCompare(b.name, "pt-BR"),
            ),
            session: session
              ? {
                  id: session.id,
                  status: session.status,
                  startedAt: session.started_at,
                  endedAt: session.ended_at,
                  recordingStatus: session.recording_status,
                }
              : null,
          };
        }),
      };
    }),
  );

// O professor inicia a transmissão somente dentro da janela da própria aula.
// A validação de janela e de posse é feita no banco (vyron_livekit_begin);
// aqui só garantimos identificação e uma resposta legível.
export const startTeacherLiveFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        roomId: z.string().min(1).max(40),
        recording: z.boolean().default(false),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const room = await context.supabase
        .from("rooms")
        .select("id,owner_id,closed,date_label,time,duration_minutes")
        .eq("id", data.roomId)
        .maybeSingle();
      if (room.error || !room.data) throw new Error("Sala não encontrada.");
      if (room.data.owner_id !== context.userId)
        throw new Error("Esta aula não está atribuída à sua conta.");
      if (room.data.closed) throw new Error("Esta sala está fechada pela administração.");

      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const begin = await supabaseAdmin.rpc("vyron_livekit_begin", {
        actor: context.userId,
        target_room: data.roomId,
        min_minutes: 15,
        recording: data.recording,
        bucket: "vyron-live-recordings",
        recording_layout: "speaker",
      });
      if (begin.error) throw new Error(begin.error.message);
      return { session: begin.data };
    }),
  );

// Encerrar: o professor confirma o término da própria aula. A transição de
// estado vive em academy_transition_lesson (end_live) e exige a aula vinculada.
export const endTeacherLiveFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({ lessonId: z.string().uuid(), expectedVersion: z.number().int().positive() })
      .strict()
      .parse(input),
  )
  .handler(async ({ context, data }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("@/lib/ai/policy.server");
      const { endLiveLesson } = await import("@/lib/academy/events.server");
      return endLiveLesson(
        {
          actor: await actorFromContext(context),
          supabase: context.supabase,
          execution: { mode: "session" },
        },
        data,
      );
    }),
  );
