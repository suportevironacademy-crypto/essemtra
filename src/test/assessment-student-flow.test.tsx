import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AssessmentRunner } from "@/components/vyron/StudentAssessments";
import { AssessmentResult } from "@/components/vyron/ai/AssessmentResult";
import type { AttemptView, PublicAssessment, StudentActivity } from "@/lib/assessments/contracts";
const mock = vi.hoisted(() => ({
  get: vi.fn(),
  save: vi.fn(),
  finish: vi.fn(),
  start: vi.fn(),
  success: vi.fn(),
}));
vi.mock("@/lib/assessments.functions", () => ({
  getAssessmentAttemptFn: mock.get,
  saveAssessmentAnswersFn: mock.save,
  finishAssessmentAttemptFn: mock.finish,
  startAssessmentAttemptFn: mock.start,
  listStudentAssessmentsFn: vi.fn(),
  getStudentAssessmentFn: vi.fn(),
}));
vi.mock("@/components/vyron/AuthProvider", () => ({
  useAccount: () => ({ account: { id: "10000000-0000-4000-8000-000000000001" } }),
}));
vi.mock("@/components/vyron/store", () => ({
  useDemo: () => ({ publicAssessments: [], attempts: {} }),
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
  useBlocker: () => ({ status: "idle" }),
}));
vi.mock("sonner", () => ({ toast: { success: mock.success } }));
const versionId = "80000000-0000-4000-8000-000000000001",
  attemptId = "80000000-0000-4000-8000-000000000002";
const assessment: PublicAssessment = {
  id: versionId,
  versionId,
  draftId: "80000000-0000-4000-8000-000000000003",
  version: 1,
  courseId: "20000000-0000-4000-8000-000000000001",
  classId: null,
  lessonIds: ["40000000-0000-4000-8000-000000000001"],
  title: "Atividade oficial",
  instructions: "Responda com atenção.",
  kind: "exam",
  rules: {
    maxScore: 10,
    durationMinutes: 30,
    attempts: 1,
    allowConsultation: false,
    reviewAnswers: true,
    showExplanations: true,
  },
  audience: { availableAt: "2020-01-01T00:00:00Z", dueAt: null, releaseRule: "scheduled" },
  questions: [
    {
      id: "q1",
      kind: "multiple_choice",
      q: "Qual fonte?",
      options: ["Fonte A", "Fonte B"],
      points: 3,
    },
    { id: "q2", kind: "short_answer", q: "Explique a fonte.", options: [], points: 7 },
  ],
  createdAt: "2026-10-21T00:00:00Z",
};
const active = (): AttemptView => ({
  id: attemptId,
  versionId,
  seq: 1,
  responses: {},
  revision: 1,
  startedAt: "2026-10-21T12:00:00Z",
  deadlineAt: "2026-10-21T12:30:00Z",
  finishedAt: null,
  status: "active",
  answered: 0,
  unanswered: 2,
  serverNow: "2026-10-21T12:00:00Z",
  releasedResult: null,
});
const activity = (): StudentActivity => ({
  id: versionId,
  title: assessment.title,
  kind: "exam",
  courseId: assessment.courseId,
  lessonIds: assessment.lessonIds,
  rules: assessment.rules,
  audience: assessment.audience,
  available: true,
  attemptCount: 1,
  attempts: [{ id: attemptId, seq: 1, status: "active", finishedAt: null, releasedScore: null }],
});
const mount = (a = activity()) =>
  render(
    <AssessmentRunner assessment={assessment} activity={a} onBack={vi.fn()} onChange={vi.fn()} />,
  );
beforeEach(() => {
  vi.clearAllMocks();
  mock.get.mockResolvedValue({ ok: true, data: active() });
  mock.save.mockImplementation(
    async ({ data }: { data: { edits: Record<string, string>; expectedRevision: number } }) => ({
      ok: true,
      data: {
        ...active(),
        responses: data.edits,
        revision: data.expectedRevision + 1,
        answered: 1,
        unanswered: 1,
      },
    }),
  );
  mock.finish.mockImplementation(async ({ data }: { data: { expectedRevision: number } }) => ({
    ok: true,
    data: {
      ...active(),
      revision: data.expectedRevision + 1,
      status: "submitted",
      finishedAt: "2026-10-21T12:05:00Z",
      answered: 1,
      unanswered: 1,
    },
  }));
});
afterEach(cleanup);
describe("persisted student assessment flow", () => {
  it("confirms blanks and waits for the in-flight save before finalizing its confirmed revision", async () => {
    let resolve!: (value: unknown) => void;
    mock.save.mockImplementation(
      () =>
        new Promise((r) => {
          resolve = r;
        }),
    );
    mount();
    fireEvent.click(await screen.findByRole("radio", { name: "Questão 1: Fonte A" }));
    await waitFor(() => expect(mock.save).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole("button", { name: "Finalizar avaliação" }));
    expect(screen.getByText(/1 questão.*sem resposta/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Confirmar finalização" }));
    expect(mock.finish).not.toHaveBeenCalled();
    expect(mock.success).not.toHaveBeenCalled();
    resolve({
      ok: true,
      data: { ...active(), responses: { q1: "Fonte A" }, revision: 2, answered: 1, unanswered: 1 },
    });
    await waitFor(() =>
      expect(mock.finish).toHaveBeenCalledWith({ data: { attemptId, expectedRevision: 2 } }),
    );
    expect(await screen.findByText("Aguardando correção do professor")).toBeInTheDocument();
  });
  it("does not show delivery success when saving fails and retains the typed response", async () => {
    mock.save.mockResolvedValue({
      ok: false,
      code: "PROVIDER_UNAVAILABLE",
      message: "Gravação indisponível.",
    });
    mount();
    fireEvent.change(await screen.findByLabelText("Resposta da questão 2"), {
      target: { value: "Minha resposta preservada" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Finalizar avaliação" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar finalização" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Gravação indisponível");
    expect(mock.finish).not.toHaveBeenCalled();
    expect(mock.success).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Resposta da questão 2")).toHaveValue("Minha resposta preservada");
  });
  it("requires explicit reload/reapply after a conflicting revision and merges only local unsaved edits", async () => {
    mock.save.mockResolvedValueOnce({
      ok: false,
      code: "CONFLICT",
      message: "Outra aba atualizou a tentativa.",
    });
    mount();
    fireEvent.change(await screen.findByLabelText("Resposta da questão 2"), {
      target: { value: "Meu texto local" },
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("Outra aba");
    mock.get.mockResolvedValue({
      ok: true,
      data: { ...active(), revision: 4, responses: { q1: "Fonte B" } },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Recarregar e reaplicar minhas alterações" }),
    );
    await waitFor(() =>
      expect(mock.save).toHaveBeenLastCalledWith({
        data: { attemptId, expectedRevision: 4, edits: { q2: "Meu texto local" } },
      }),
    );
  });
  it("recovers confirmed answers after remount and displays time from the server clock", async () => {
    mock.get.mockResolvedValue({
      ok: true,
      data: { ...active(), responses: { q2: "Resposta já confirmada" } },
    });
    const first = mount();
    expect(await screen.findByLabelText("Resposta da questão 2")).toHaveValue(
      "Resposta já confirmada",
    );
    expect(screen.getByLabelText("Tempo restante")).toHaveTextContent(/29:|30:00/);
    first.unmount();
    mount();
    expect(await screen.findByLabelText("Resposta da questão 2")).toHaveValue(
      "Resposta já confirmada",
    );
    expect(mock.save).not.toHaveBeenCalled();
  });
  it("uses real attempt limits and displays a pending result without inventing a score", async () => {
    mock.get.mockResolvedValue({
      ok: true,
      data: { ...active(), status: "submitted", finishedAt: "2026-10-21T12:10:00Z" },
    });
    const a = activity();
    a.attempts[0]!.status = "submitted";
    mount(a);
    expect(await screen.findByText("Aguardando correção do professor")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Refazer avaliação" })).not.toBeInTheDocument();
    expect(screen.queryByText(/Nota: 0/)).not.toBeInTheDocument();
  });
  it("renders only human-released result details supplied by the server", () => {
    const result = {
      id: attemptId,
      attemptId,
      revision: 1,
      score: 3,
      maxScore: 10,
      normalizedScore: 3,
      earned: 3,
      totalPoints: 10,
      correct: 1,
      incorrect: 0,
      unanswered: 1,
      feedback: "Conferido",
      items: [],
      reviewerId: "10000000-0000-4000-8000-000000000003",
      analysisVersion: 0,
      releasedAt: "2026-10-21T12:10:00Z",
    };
    render(<AssessmentResult result={result} />);
    expect(screen.getByText("3,0 / 10")).toBeInTheDocument();
    expect(screen.getByText("30%")).toBeInTheDocument();
    expect(screen.queryByText(/Resposta correta/)).not.toBeInTheDocument();
  });
  it("serializes a newer edit behind an in-flight autosave without dropping it", async () => {
    let resolve!: (value: unknown) => void;
    mock.save.mockImplementationOnce(
      () =>
        new Promise((r) => {
          resolve = r;
        }),
    );
    mount();
    const input = await screen.findByLabelText("Resposta da questão 2");
    fireEvent.change(input, { target: { value: "Primeiro texto" } });
    await waitFor(() => expect(mock.save).toHaveBeenCalledTimes(1));
    fireEvent.change(input, { target: { value: "Texto mais recente" } });
    resolve({ ok: true, data: { ...active(), responses: { q2: "Primeiro texto" }, revision: 2 } });
    await waitFor(() =>
      expect(mock.save).toHaveBeenLastCalledWith({
        data: { attemptId, expectedRevision: 2, edits: { q2: "Texto mais recente" } },
      }),
    );
    expect(input).toHaveValue("Texto mais recente");
  });
  it("reconciles an expired server deadline once without submitting from the browser", async () => {
    mock.get
      .mockResolvedValueOnce({ ok: true, data: { ...active(), serverNow: "2026-10-21T12:31:00Z" } })
      .mockResolvedValue({
        ok: true,
        data: { ...active(), status: "submitted", finishedAt: "2026-10-21T12:30:00Z" },
      });
    mount();
    expect(await screen.findByText("Aguardando correção do professor")).toBeInTheDocument();
    expect(mock.get).toHaveBeenCalledTimes(2);
    expect(mock.finish).not.toHaveBeenCalled();
  });
  it("rejects a selected attempt belonging to a different assessment", async () => {
    mock.get.mockResolvedValue({
      ok: true,
      data: { ...active(), versionId: "80000000-0000-4000-8000-000000000099" },
    });
    mount();
    expect(await screen.findByRole("alert")).toHaveTextContent("outra atividade");
    expect(screen.queryByLabelText("Resposta da questão 2")).not.toBeInTheDocument();
  });
  it("selects the newly confirmed retake instead of the previous submitted attempt", async () => {
    const a = activity();
    a.rules = { ...a.rules, attempts: 2 };
    a.attempts[0]!.status = "submitted";
    const nextId = "80000000-0000-4000-8000-000000000005";
    mock.get.mockImplementation(async ({ data }: { data: { attemptId: string } }) => ({
      ok: true,
      data:
        data.attemptId === nextId
          ? { ...active(), id: nextId, seq: 2 }
          : { ...active(), status: "submitted", finishedAt: "2026-10-21T12:10:00Z" },
    }));
    mock.start.mockResolvedValue({ ok: true, data: { ...active(), id: nextId, seq: 2 } });
    render(
      <AssessmentRunner
        assessment={{ ...assessment, rules: a.rules }}
        activity={a}
        onBack={vi.fn()}
        onChange={vi.fn()}
      />,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Refazer avaliação" }));
    await waitFor(() => expect(mock.get).toHaveBeenCalledWith({ data: { attemptId: nextId } }));
  });
});
