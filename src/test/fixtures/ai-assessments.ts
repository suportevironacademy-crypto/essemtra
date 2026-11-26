import { randomUUID, createHash } from "node:crypto";
import { fixtureIds as ids } from "./ai-foundation";
import type { AssessmentDraft, Audience } from "@/lib/assessments/contracts";

export function draftFixture(): AssessmentDraft {
  const text = "Official source A",
    hash = createHash("sha256").update(text).digest("hex");
  const source = {
    id: `lesson:${ids.lessonA}:1:body:${hash}`,
    lessonId: ids.lessonA,
    lessonVersion: 1,
    materialId: null,
    page: null,
    text,
    contentHash: hash,
  };
  return {
    id: randomUUID(),
    revision: 0,
    state: "draft",
    courseId: ids.courseA,
    classId: null,
    lessonIds: [ids.lessonA],
    title: "Avaliação de fonte oficial",
    instructions: "Responda com atenção.",
    kind: "exam",
    parentVersionId: null,
    rules: {
      maxScore: 10,
      durationMinutes: 30,
      attempts: 2,
      allowConsultation: false,
      reviewAnswers: true,
      showExplanations: true,
    },
    questions: [
      {
        id: randomUUID(),
        kind: "multiple_choice",
        q: "Qual fonte é oficial?",
        options: ["Official source A", "Outra fonte"],
        points: 3,
        difficulty: "easy",
        topic: "Fontes",
        sourceIds: [source.id],
        answerKey: {
          correctAnswer: "Official source A",
          acceptedAnswers: [],
          caseSensitive: false,
          rubric: "",
          explanation: "A fonte registrada é A.",
        },
      },
    ],
    sources: [source],
    origin: null,
  };
}
export const audienceFixture = (): Audience => ({
  kind: "students",
  classId: null,
  studentIds: [ids.studentA],
  availableAt: "2020-01-01T00:00:00.000Z",
  dueAt: null,
  releaseRule: "scheduled",
});
