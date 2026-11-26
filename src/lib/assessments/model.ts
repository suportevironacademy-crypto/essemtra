import type { AssessmentDraft, PublicAssessment } from "./contracts";
export function normalizeShortAnswer(value: string, caseSensitive: boolean): string {
  const normalized = value.normalize("NFC").trim().replace(/\s+/g, " ");
  return caseSensitive ? normalized : normalized.toLocaleLowerCase("pt-BR");
}
export function publicQuestions(draft: AssessmentDraft): PublicAssessment["questions"] {
  return draft.questions.map(({ id, kind, q, options, points }) => ({
    id,
    kind,
    q,
    options,
    points,
  }));
}
