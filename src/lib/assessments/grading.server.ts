import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { AiPolicyContext } from "@/lib/ai/contracts";
import { AiError } from "@/lib/ai/errors";
import { generationSourceSchema } from "@/lib/academy/contracts";
import {
  attemptViewSchema,
  gradeProposalSchema,
  gradeReleaseSchema,
  publishedVersionSchema,
  questionDraftSchema,
  releasedResultSchema,
} from "./contracts";
import type { ObjectiveGrade, QuestionDraft, ReleasedResult } from "./contracts";
import { normalizeShortAnswer } from "./model";
import { assessmentResult } from "./repository.server";

function gradeQuestions(
  questions: QuestionDraft[],
  responses: Record<string, string>,
): ObjectiveGrade {
  if (Object.keys(responses).some((id) => !questions.some((q) => q.id === id)))
    throw new AiError("INVALID_INPUT", "Resposta fora desta versão da avaliação.");
  let earned = 0,
    answered = 0;
  const items = questions.map((question) => {
    const response = responses[question.id] ?? "",
      blank = !response.trim();
    if (!blank) answered++;
    const correct =
      question.kind === "essay"
        ? null
        : !blank &&
          (question.kind === "short_answer"
            ? question.answerKey.acceptedAnswers.some(
                (answer) =>
                  normalizeShortAnswer(answer, question.answerKey.caseSensitive) ===
                  normalizeShortAnswer(response, question.answerKey.caseSensitive),
              )
            : response === question.answerKey.correctAnswer);
    const awardedPoints = correct ? question.points : 0;
    earned += awardedPoints;
    return { questionId: question.id, awardedPoints, maxPoints: question.points, correct };
  });
  return {
    items,
    earned,
    totalPoints: questions.reduce((n, q) => n + q.points, 0),
    answered,
    unanswered: questions.length - answered,
  };
}
/** Backend-only primitive. Its callers authorize the responsible teacher first. */
export async function gradeObjectiveQuestions(
  versionId: string,
  responses: Record<string, string>,
): Promise<ObjectiveGrade> {
  if (
    !z.string().uuid().safeParse(versionId).success ||
    !z.record(z.string().max(20000)).safeParse(responses).success
  )
    throw new AiError("INVALID_INPUT", "Dados da correção inválidos.");
  const questions = z
    .array(questionDraftSchema)
    .parse(
      assessmentResult(
        await supabaseAdmin.rpc("assessment_objective_data", { p_version: versionId }),
      ),
    );
  return gradeQuestions(questions, responses);
}
export const gradingContextSchema = z
  .object({
    attempt: attemptViewSchema,
    assessment: publishedVersionSchema,
    questions: z.array(questionDraftSchema),
    sources: z.array(generationSourceSchema),
    proposals: z.array(gradeProposalSchema).max(20),
  })
  .strict();
export type GradingContext = z.infer<typeof gradingContextSchema> & { objective: ObjectiveGrade };
export async function getTeacherGradingContext(
  ctx: AiPolicyContext,
  attemptId: string,
): Promise<GradingContext> {
  if (!z.string().uuid().safeParse(attemptId).success)
    throw new AiError("INVALID_INPUT", "Tentativa inválida.");
  const data = gradingContextSchema.parse(
    assessmentResult(
      await supabaseAdmin.rpc("assessment_grading_context", {
        p_actor: ctx.actor.userId,
        p_attempt: attemptId,
      }),
    ),
  );
  return { ...data, objective: gradeQuestions(data.questions, data.attempt.responses) };
}
export async function getReleasedResult(
  ctx: AiPolicyContext,
  attemptId: string,
): Promise<ReleasedResult | null> {
  if (!z.string().uuid().safeParse(attemptId).success)
    throw new AiError("INVALID_INPUT", "Tentativa inválida.");
  const response = await supabaseAdmin.rpc("assessment_released_result", {
    p_actor: ctx.actor.userId,
    p_attempt: attemptId,
  });
  if (response.error) assessmentResult(response);
  return response.data === null ? null : releasedResultSchema.parse(response.data);
}
export async function releaseGrade(
  ctx: AiPolicyContext,
  input: z.infer<typeof gradeReleaseSchema>,
): Promise<ReleasedResult> {
  if (ctx.execution.mode !== "session")
    throw new AiError("FORBIDDEN", "A liberação da nota exige revisão e ação do professor.");
  const parsed = gradeReleaseSchema.safeParse(input);
  if (!parsed.success)
    throw new AiError("INVALID_INPUT", "Confira a pontuação e a justificativa da revisão.");
  const data = parsed.data,
    context = await getTeacherGradingContext(ctx, data.attemptId);
  const objective = Object.fromEntries(
    context.objective.items
      .filter(
        (item) =>
          context.questions.find((q) => q.id === item.questionId)?.kind !== "essay" ||
          !(context.attempt.responses[item.questionId] ?? "").trim(),
      )
      .map((item) => [item.questionId, item.awardedPoints]),
  );
  return releasedResultSchema.parse(
    assessmentResult(
      await supabaseAdmin.rpc("assessment_release_grade", {
        p_actor: ctx.actor.userId,
        p_attempt: data.attemptId,
        p_expected: data.expectedRevision,
        p_proposal: data.proposalId!,
        p_awarded: data.awardedPoints,
        p_objective: objective,
        p_feedback: data.feedback,
        p_justification: data.justification ?? "",
      }),
    ),
  );
}
