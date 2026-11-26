// Os dados da plataforma vivem no Supabase (lidos e gravados por server functions).
// Reservas e arquivo legado são vinculados à identidade autenticada.
// A jornada canônica de avaliações usa serviços próprios com revisão do servidor.
import { useSyncExternalStore } from "react";
import { toast } from "sonner";
import { type Attempt } from "./assessment-model";
import type { AiAssessment } from "./assessment-model";
import type { PublicAssessment } from "@/lib/assessments/public-view";
import {
  getPlatform,
  saveRoomFn,
  removeRoomFn,
  bookRoomFn,
  saveAssessmentFn,
  removeAssessmentFn,
  saveAttemptFn,
  reviewAttemptFn,
  type StudentRow,
  type AttemptRow,
} from "@/lib/platform.functions";
export type { AiAssessment, Question } from "./assessment-model";
export type { StudentRow };

export type TeacherRoom = {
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
type State = {
  students: StudentRow[];
  legacyStudents: StudentRow[];
  rooms: TeacherRoom[];
  bookings: string[];
  assessments: AiAssessment[];
  publicAssessments: PublicAssessment[];
  answers: Record<string, number>;
  attempts: Record<string, Attempt[]>;
};

const empty: State = {
  students: [],
  legacyStudents: [],
  rooms: [],
  bookings: [],
  assessments: [],
  publicAssessments: [],
  answers: {},
  attempts: {},
};
let state: State = empty;
let hydrating = false;
let hydrated = false;
const listeners = new Set<() => void>();

let accountId: string | null = null;
let generation = 0;
export function setAccountIdentity(id: string | null) {
  if (id === accountId) return;
  accountId = id;
  generation++;
  state = empty;
  hydrated = false;
  hydrating = false;
  listeners.forEach((l) => l());
  if (id) hydrate();
}
function myKey() {
  return accountId ?? "";
}
export const uid = () => Math.random().toString(36).slice(2, 8);
export { myKey };

function attemptFrom(row: AttemptRow): Attempt {
  const a: Attempt = {
    id: row.id,
    responses: row.responses,
    startedAt: row.startedAt,
    key: row.key,
    seq: row.seq,
  };
  if (row.finishedAt !== null) a.finishedAt = row.finishedAt;
  if (row.score !== null) a.score = row.score;
  if (row.earned !== null) a.earned = row.earned;
  if (row.pending !== null) a.pending = row.pending;
  if (row.feedback !== null) a.feedback = row.feedback;
  return a;
}

function hydrate() {
  if (hydrating || hydrated || !accountId || typeof window === "undefined") return;
  const current = generation;
  hydrating = true;
  getPlatform()
    .then((d) => {
      if (current !== generation) return;
      const attempts: Record<string, Attempt[]> = {};
      for (const row of d.attempts) (attempts[row.assessmentId] ??= []).push(attemptFrom(row));
      const answers: Record<string, number> = {};
      for (const [id, list] of Object.entries(attempts)) {
        const last = list.filter((x) => x.key === myKey() && x.finishedAt !== undefined).at(-1);
        if (last?.score !== undefined) answers[id] = last.score;
      }
      state = {
        students: d.students,
        legacyStudents: d.legacyStudents,
        rooms: d.rooms,
        bookings: d.bookings,
        assessments: d.assessments,
        publicAssessments: d.publicAssessments,
        answers,
        attempts,
      };
      hydrated = true;
      listeners.forEach((l) => l());
    })
    .catch((e) => {
      if (current !== generation) return;
      console.error("getPlatform", e);
      hydrating = false;
      hydrated = false; // permite nova tentativa depois
      toast.error("Não foi possível carregar os dados do banco.");
    })
    .finally(() => {
      if (current === generation && hydrated) hydrating = false;
    });
}

function set(next: Partial<State>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}
function acceptAttempt(row: AttemptRow) {
  const attempt = attemptFrom(row);
  const list = [...(state.attempts[row.assessmentId] ?? [])];
  const index = list.findIndex((item) => item.key === row.key && item.seq === row.seq);
  if (index < 0) list.push(attempt);
  else list[index] = attempt;
  set({
    attempts: { ...state.attempts, [row.assessmentId]: list },
    ...(row.score !== null ? { answers: { ...state.answers, [row.assessmentId]: row.score } } : {}),
  });
}
async function saveConfirmedAttempt(assessmentId: string, attempt: Attempt) {
  const current = generation;
  const result = await saveAttemptFn({
    data: {
      assessmentId,
      attemptId: attempt.id ?? null,
      responses: attempt.responses,
      finish: attempt.finishedAt !== undefined,
    },
  });
  if (!result.ok) throw new Error(result.error);
  if (current !== generation) throw new Error("A sessão mudou. Entre novamente para continuar.");
  acceptAttempt(result.attempt);
}
const subscribe = (l: () => void) => {
  hydrate();
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

export function useDemo() {
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => empty,
  );
}

const sync = (p: Promise<unknown>) => {
  p.then((r) => {
    const res = r as { ok?: boolean; error?: string } | undefined;
    if (res && res.ok === false)
      toast.error(res.error || "Não foi possível salvar no banco de dados.");
  }).catch((e) => {
    console.error(e);
    toast.error("Não foi possível salvar no banco de dados.");
  });
};

export const demo = {
  addRoom: (
    r: Omit<TeacherRoom, "id" | "live" | "custom" | "seats" | "closed" | "durationMinutes">,
  ) => {
    const room: TeacherRoom = {
      ...r,
      id: `p${uid()}`,
      seats: 0,
      live: false,
      custom: true,
      closed: false,
      durationMinutes: 60,
    };
    set({ rooms: [room, ...state.rooms] });
    sync(saveRoomFn({ data: { room } }));
  },
  removeRoom: (id: string) => {
    set({ rooms: state.rooms.filter((r) => r.id !== id) });
    sync(removeRoomFn({ data: { id } }));
  },
  book: (id: string) => {
    if (state.bookings.includes(id)) return;
    const bookings = [...state.bookings, id];
    set({
      bookings,
      rooms: state.rooms.map((r) => (r.id === id ? { ...r, seats: r.seats + 1 } : r)),
    });
    sync(
      bookRoomFn({ data: { roomId: id, studentKey: myKey() } }).then((r) => {
        if (r && typeof r.seats === "number") {
          const seats = r.seats;
          set({ rooms: state.rooms.map((x) => (x.id === id ? { ...x, seats } : x)) });
        }
        return r;
      }),
    );
  },
  saveAssessment: (a: AiAssessment) => {
    set({ assessments: [a, ...state.assessments.filter((x) => x.id !== a.id)] });
    sync(saveAssessmentFn({ data: { doc: a } }));
  },
  removeAssessment: (id: string) => {
    set({ assessments: state.assessments.filter((a) => a.id !== id) });
    sync(removeAssessmentFn({ data: { id } }));
  },
  startAttempt: async (assessment: AiAssessment | PublicAssessment) => {
    const id = assessment.id;
    const key = myKey();
    const previous = (state.attempts[id] ?? []).filter((a) => a.key === key);
    if (previous.some((a) => a.finishedAt === undefined)) return;
    const seq = previous.length;
    const attempt: Attempt = { responses: {}, startedAt: Date.now(), key, seq };
    await saveConfirmedAttempt(id, attempt);
  },
  respond: (id: string, index: number, value: string) => {
    const list = (state.attempts[id] ?? []).map((a) =>
      a.key === myKey() && a.finishedAt === undefined
        ? { ...a, responses: { ...a.responses, [index]: value } }
        : a,
    );
    set({ attempts: { ...state.attempts, [id]: list } });
    const attempt = list.find((a) => a.key === myKey() && a.finishedAt === undefined);
    if (attempt?.id) sync(saveConfirmedAttempt(id, attempt));
  },
  finishAttempt: async (assessment: AiAssessment | PublicAssessment) => {
    const active = (state.attempts[assessment.id] ?? []).find(
      (a) => a.key === myKey() && a.finishedAt === undefined,
    );
    if (!active) return;
    if (active.seq === undefined) throw new Error("Recarregue a tentativa antes de finalizar.");
    await saveConfirmedAttempt(assessment.id, { ...active, finishedAt: Date.now() });
  },
  reviewAttempt: async (id: string, index: number, score: number, feedback: string) => {
    const current = generation;
    const attempt = state.attempts[id]?.[index];
    if (!attempt) throw new Error("Tentativa não encontrada.");
    const result = await reviewAttemptFn({
      data: {
        assessmentId: id,
        studentKey: attempt.key ?? myKey(),
        seq: attempt.seq ?? index,
        score,
        feedback,
      },
    });
    if (!result.ok) throw new Error(result.error);
    if (current === generation) acceptAttempt(result.attempt);
  },
};
