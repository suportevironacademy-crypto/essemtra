export type Question = {
  id?: string;
  q: string;
  options: string[];
  answer: string;
  points?: number;
};
export type Publication = {
  audience: "class" | "students";
  studentIds: string[];
  classLang: string;
  classLevel: string;
  availableAt: string;
  dueAt: string;
  duration: number;
  attempts: number;
  showGrade: boolean;
};
export type AiAssessment = {
  id: string;
  lang: string;
  level: string;
  theme: string;
  type: string;
  questions: Question[];
  published: boolean;
  createdAt: number;
  title?: string;
  instructions?: string;
  kind?: string;
  professor?: string;
  difficulty?: string;
  publication?: Publication;
  courseId?: string | null;
  classId?: string | null;
  lessonIds?: string[];
};
export type Attempt = {
  id?: string;
  responses: Record<number, string>;
  startedAt: number;
  finishedAt?: number;
  score?: number;
  earned?: number;
  pending?: boolean;
  feedback?: string;
  key?: string;
  seq?: number;
};
export const pointsOf = (q: { points?: number }) => q.points ?? 1;
export const totalPoints = (a: { questions: readonly { points?: number }[] }) =>
  a.questions.reduce((n, q) => n + pointsOf(q), 0);
export const assessmentTitle = (a: { title?: string; theme: string }) =>
  a.title || a.theme || "Nova avaliação";
export const newAssessment = (id: string): AiAssessment => ({
  id,
  lang: "Inglês",
  level: "Nível 2",
  theme: "",
  title: "Nova avaliação",
  instructions: "Leia cada questão com atenção e selecione a resposta correta.",
  kind: "Avaliação",
  difficulty: "Intermediária",
  type: "Múltipla escolha",
  questions: [],
  published: false,
  createdAt: Date.now(),
});
export function moveQuestion(questions: Question[], index: number, direction: number) {
  const next = [...questions];
  const target = index + direction;
  const current = next[index];
  const other = next[target];
  if (!current || !other) return next;
  next[index] = other;
  next[target] = current;
  return next;
}
export function validateAssessment(a: AiAssessment) {
  if (!a.title?.trim() || !a.theme.trim()) return "Preencha título e tema.";
  if (!a.questions.length) return "Adicione pelo menos uma questão.";
  for (const [i, q] of a.questions.entries()) {
    if (!q.q.trim() || pointsOf(q) <= 0)
      return `Complete o enunciado e a pontuação da questão ${i + 1}.`;
    if (
      q.options.length &&
      (q.options.some((o) => !o.trim()) ||
        new Set(q.options).size !== q.options.length ||
        !q.options.includes(q.answer))
    )
      return `Revise as alternativas e a resposta correta da questão ${i + 1}.`;
    if (!q.options.length && !q.answer.trim())
      return `Informe a resposta modelo da questão ${i + 1}.`;
  }
  return null;
}
export function isAssigned(
  a: AiAssessment,
  student: { id: string; course: string; level: string },
) {
  if (!a.published) return false;
  const p = a.publication;
  if (!p) return true;
  return p.audience === "students"
    ? p.studentIds.includes(student.id)
    : p.classLang === student.course && p.classLevel === student.level;
}
type TimedAssessment = {
  published: boolean;
  publication?:
    | { availableAt: string; dueAt: string; duration: number; attempts: number; showGrade: boolean }
    | undefined;
};
export function accessReason(a: TimedAssessment, attempts: Attempt[], now = Date.now()) {
  const p = a.publication;
  if (!a.published) return "Avaliação indisponível";
  if (p && now < new Date(p.availableAt).getTime()) return "Agendada";
  if (p && now > new Date(p.dueAt).getTime()) return "Prazo encerrado";
  if (attempts.filter((x) => x.finishedAt !== undefined).length >= (p?.attempts ?? 1))
    return "Tentativas esgotadas";
  return null;
}
export function gradeAttempt(a: AiAssessment, responses: Record<number, string>) {
  const earned = a.questions.reduce(
    (n, q, i) => n + (q.options.length && responses[i] === q.answer ? pointsOf(q) : 0),
    0,
  );
  const pending = a.questions.some((q) => !q.options.length);
  return {
    earned,
    pending,
    score: totalPoints(a) ? Math.round((earned / totalPoints(a)) * 100) / 10 : 0,
  };
}
export function attemptSeconds(a: TimedAssessment, attempt: Attempt, now = Date.now()) {
  const end = Math.min(
    attempt.startedAt + (a.publication?.duration ?? 30) * 60000,
    a.publication ? new Date(a.publication.dueAt).getTime() : Infinity,
  );
  return Math.max(0, Math.ceil((end - now) / 1000));
}
