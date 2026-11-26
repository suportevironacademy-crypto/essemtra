import { describe, expect, it } from "vitest";
import {
  accessReason,
  attemptSeconds,
  gradeAttempt,
  isAssigned,
  moveQuestion,
  newAssessment,
  totalPoints,
  validateAssessment,
  type AiAssessment,
} from "@/components/vyron/assessment-model";
const a: AiAssessment = {
  ...newAssessment("test"),
  title: "Inglês",
  theme: "Verbos",
  published: true,
  questions: [
    { q: "A?", options: ["a", "b"], answer: "a", points: 3 },
    { q: "B?", options: ["a", "b"], answer: "b", points: 7 },
  ],
  publication: {
    audience: "class",
    classLang: "Inglês",
    classLevel: "Nível 2",
    studentIds: [],
    availableAt: "2026-10-19T00:00:00Z",
    dueAt: "2026-10-21T00:00:00Z",
    duration: 30,
    attempts: 2,
    showGrade: false,
  },
};
describe("Centralized assessment rules", () => {
  it("uses each question's configured points", () => {
    expect(totalPoints(a)).toBe(10);
    expect(gradeAttempt(a, { 0: "a", 1: "a" }).score).toBe(3);
  });
  it("moves questions without losing answers or points", () => {
    expect(moveQuestion(a.questions, 0, 1)[0]).toEqual(a.questions[1]);
  });
  it("does not expose teacher drafts to the student", () => {
    expect(
      isAssigned({ ...a, published: false }, { id: "joao", course: "Inglês", level: "Nível 2" }),
    ).toBe(false);
  });
  it("assigns only selected students", () => {
    expect(
      isAssigned(
        {
          ...a,
          publication: {
            ...(a.publication as NonNullable<AiAssessment["publication"]>),
            audience: "students",
            studentIds: ["maria"],
          },
        },
        { id: "joao", course: "Inglês", level: "Nível 2" },
      ),
    ).toBe(false);
  });
  it("matches both class subject and level", () => {
    expect(isAssigned(a, { id: "joao", course: "Inglês", level: "Nível 1" })).toBe(false);
    expect(isAssigned(a, { id: "joao", course: "Inglês", level: "Nível 2" })).toBe(true);
  });
  it("enforces publication date and deadline", () => {
    expect(accessReason(a, [], Date.parse("2026-10-18"))).toBe("Agendada");
    expect(accessReason(a, [], Date.parse("2026-10-22"))).toBe("Prazo encerrado");
  });
  it("enforces the configured number of attempts", () => {
    expect(
      accessReason(
        a,
        [
          { responses: {}, startedAt: 1, finishedAt: 2 },
          { responses: {}, startedAt: 3, finishedAt: 4 },
        ],
        Date.parse("2026-10-20"),
      ),
    ).toBe("Tentativas esgotadas");
  });
  it("enforces the configured duration", () => {
    expect(
      attemptSeconds(
        a,
        { responses: {}, startedAt: Date.parse("2026-10-20T10:00Z") },
        Date.parse("2026-10-20T10:15Z"),
      ),
    ).toBe(900);
  });
  it("keeps written responses pending teacher correction", () => {
    expect(
      gradeAttempt(
        { ...a, questions: [{ q: "Explique", options: [], answer: "Modelo", points: 10 }] },
        { 0: "Resposta" },
      ).pending,
    ).toBe(true);
  });
  it("requires valid alternatives and correct answers before publication", () => {
    expect(
      validateAssessment({ ...a, questions: [{ q: "A?", options: ["a", "b"], answer: "c" }] }),
    ).not.toBeNull();
    expect(validateAssessment(a)).toBeNull();
  });
});
