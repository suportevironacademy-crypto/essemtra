import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { demo, setAccountIdentity, useDemo } from "@/components/vyron/store";
import type { AiAssessment } from "@/components/vyron/assessment-model";

const external = vi.hoisted(() => ({ save: vi.fn() }));
vi.mock("@/lib/platform.functions", () => ({
  getPlatform: async () => ({
    students: [],
    legacyStudents: [],
    rooms: [],
    bookings: [],
    assessments: [],
    publicAssessments: [],
    attempts: [
      {
        id: "attempt-1",
        key: "student-account",
        assessmentId: "proof",
        seq: 0,
        responses: { 0: "A" },
        startedAt: 1000,
        finishedAt: null,
        score: null,
        earned: null,
        pending: true,
        feedback: null,
      },
    ],
  }),
  saveAttemptFn: external.save,
  saveRoomFn: vi.fn(),
  removeRoomFn: vi.fn(),
  bookRoomFn: vi.fn(),
  saveAssessmentFn: vi.fn(),
  removeAssessmentFn: vi.fn(),
  reviewAttemptFn: vi.fn(),
}));

function Observer() {
  const { attempts, answers } = useDemo();
  const attempt = attempts["proof"]?.[0];
  return (
    <>
      <output aria-label="estado">
        {!attempt ? "carregando" : attempt.finishedAt === undefined ? "respondendo" : "entregue"}
      </output>
      <output aria-label="nota">{answers["proof"] ?? "sem nota"}</output>
    </>
  );
}
const assessment: AiAssessment = {
  id: "proof",
  lang: "Português",
  level: "A1",
  theme: "Aula",
  type: "Múltipla escolha",
  published: true,
  createdAt: 0,
  questions: [{ id: "q-1", q: "A?", options: ["A", "B"], answer: "A", points: 10 }],
};
afterEach(() => {
  cleanup();
  setAccountIdentity(null);
  vi.clearAllMocks();
});

describe("server-confirmed attempt store", () => {
  it("keeps an attempt editable after failed delivery and adopts only the confirmed server grade", async () => {
    let finish!: (value: unknown) => void;
    external.save.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    setAccountIdentity("student-account");
    render(<Observer />);
    await waitFor(() => expect(screen.getByLabelText("estado")).toHaveTextContent("respondendo"));
    let result!: Promise<unknown>;
    act(() => {
      result = Promise.resolve(demo.finishAttempt(assessment)).catch((error) => error);
    });
    expect(screen.getByLabelText("estado")).toHaveTextContent("respondendo");
    expect(screen.getByLabelText("nota")).toHaveTextContent("sem nota");
    expect(external.save).toHaveBeenCalledWith({
      data: { assessmentId: "proof", attemptId: "attempt-1", responses: { 0: "A" }, finish: true },
    });
    await act(async () => {
      finish({ ok: false, error: "Falha de gravação" });
      await result;
    });
    expect(screen.getByLabelText("estado")).toHaveTextContent("respondendo");
    external.save.mockResolvedValueOnce({
      ok: true,
      attempt: {
        id: "attempt-1",
        key: "student-account",
        assessmentId: "proof",
        seq: 0,
        responses: { 0: "A" },
        startedAt: 1000,
        finishedAt: 2000,
        score: 7.3,
        earned: 7.3,
        pending: false,
        feedback: "Liberada pelo professor",
      },
    });
    await act(async () => {
      await demo.finishAttempt(assessment);
    });
    expect(screen.getByLabelText("estado")).toHaveTextContent("entregue");
    expect(screen.getByLabelText("nota")).toHaveTextContent("7.3");
  });
});
