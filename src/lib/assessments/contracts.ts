import { z } from "zod";
import { generationSourceSchema } from "@/lib/academy/contracts";
import { publicQuestionSchema } from "./public-view";
import { aiJobSchema, aiScopeSchema } from "@/lib/ai/contracts";

export const questionKindSchema = z.enum([
  "multiple_choice",
  "true_false",
  "short_answer",
  "essay",
]);
export type QuestionKind = z.infer<typeof questionKindSchema>;
export const answerKeySchema = z
  .object({
    correctAnswer: z.string().max(2000).nullable(),
    acceptedAnswers: z.array(z.string().trim().min(1).max(2000)).max(100),
    caseSensitive: z.boolean(),
    rubric: z.string().max(20000),
    explanation: z.string().max(20000),
  })
  .strict();
export type AnswerKey = z.infer<typeof answerKeySchema>;
export const questionDraftSchema = publicQuestionSchema
  .extend({
    id: z.string().min(1).max(100),
    q: z.string().trim().min(1).max(10000),
    options: z.array(z.string().trim().min(1).max(2000)).max(8),
    points: z.number().finite().positive().max(10000),
    difficulty: z.enum(["easy", "medium", "hard"]),
    topic: z.string().trim().min(1).max(300),
    sourceIds: z.array(z.string().min(1).max(200)).min(1).max(30),
    answerKey: answerKeySchema,
  })
  .strict()
  .superRefine((q, ctx) => {
    const fail = (message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, message });
    if (
      new Set(
        q.options.map((value) =>
          value.normalize("NFC").replace(/\s+/g, " ").toLocaleLowerCase("pt-BR"),
        ),
      ).size !== q.options.length
    )
      fail("Alternativas duplicadas.");
    if (
      q.kind === "multiple_choice" &&
      (q.options.length < 2 ||
        q.answerKey.correctAnswer === null ||
        !q.options.includes(q.answerKey.correctAnswer))
    )
      fail("Confira as alternativas e o gabarito.");
    if (
      q.kind === "true_false" &&
      (q.options.length !== 2 ||
        !q.options.includes("Verdadeiro") ||
        !q.options.includes("Falso") ||
        q.answerKey.correctAnswer === null ||
        !q.options.includes(q.answerKey.correctAnswer))
    )
      fail("Use Verdadeiro e Falso e selecione a resposta.");
    if ((q.kind === "short_answer" || q.kind === "essay") && q.options.length)
      fail("Este tipo não usa alternativas.");
    if (q.kind === "short_answer" && !q.answerKey.acceptedAnswers.length)
      fail("Informe as respostas aceitas.");
    if (q.kind === "essay" && !q.answerKey.rubric.trim()) fail("Informe a rubrica.");
  });
export type QuestionDraft = z.infer<typeof questionDraftSchema>;
export const assessmentRulesSchema = z
  .object({
    maxScore: z.number().finite().positive().max(10000),
    durationMinutes: z.number().int().min(1).max(240),
    attempts: z.number().int().min(1).max(100),
    allowConsultation: z.boolean(),
    reviewAnswers: z.boolean(),
    showExplanations: z.boolean(),
  })
  .strict();
export const audienceSchema = z
  .object({
    kind: z.enum(["class", "students"]),
    classId: z.string().uuid().nullable(),
    studentIds: z.array(z.string().uuid()).max(1000),
    availableAt: z.string().datetime({ offset: true }),
    dueAt: z.string().datetime({ offset: true }).nullable(),
    releaseRule: z.enum(["scheduled", "lesson_completed", "live_ended"]),
  })
  .strict()
  .superRefine((a, ctx) => {
    if (
      a.kind === "class"
        ? !a.classId || a.studentIds.length > 0
        : a.classId !== null || !a.studentIds.length
    )
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Selecione uma turma ou contas matriculadas.",
      });
    if (a.dueAt && Date.parse(a.dueAt) <= Date.parse(a.availableAt))
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "O prazo deve ser posterior à disponibilidade.",
      });
    if (new Set(a.studentIds).size !== a.studentIds.length)
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Destinatários duplicados." });
  });
export type Audience = z.infer<typeof audienceSchema>;
export const assessmentDraftSchema = z
  .object({
    id: z.string().uuid(),
    revision: z.number().int().nonnegative(),
    state: z.enum(["draft", "in_review", "published", "archived"]),
    courseId: z.string().uuid(),
    classId: z.string().uuid().nullable(),
    lessonIds: z.array(z.string().uuid()).min(1).max(60),
    title: z.string().trim().min(1).max(300),
    instructions: z.string().max(20000),
    kind: z.enum(["exam", "exercise"]),
    rules: assessmentRulesSchema,
    questions: z.array(questionDraftSchema).min(1).max(60),
    sources: z.array(generationSourceSchema).min(1).max(1000),
    parentVersionId: z.string().uuid().nullable(),
    origin: z
      .object({
        jobId: z.string().uuid(),
        action: z.enum(["generate", "regenerate_question", "append_questions", "create_review"]),
        configVersion: z.number().int().positive(),
        generatedAt: z.string().datetime({ offset: true }),
      })
      .strict()
      .nullable(),
  })
  .strict()
  .superRefine((d, ctx) => {
    const fail = (message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, message });
    if (d.kind === "exam" && d.rules.maxScore !== 10) fail("Provas usam nota máxima 10.");
    if (new Set(d.questions.map((q) => q.id)).size !== d.questions.length)
      fail("IDs de questão duplicados.");
    if (new Set(d.sources.map((s) => s.id)).size !== d.sources.length) fail("Fontes duplicadas.");
    const sourceIds = new Set(d.sources.map((s) => s.id));
    if (d.questions.some((q) => q.sourceIds.some((id) => !sourceIds.has(id))))
      fail("Questão com fonte inexistente.");
    if (d.sources.some((s) => !d.lessonIds.includes(s.lessonId)))
      fail("Fonte fora das aulas selecionadas.");
  });
export type AssessmentDraft = z.infer<typeof assessmentDraftSchema>;
const publicAudienceSchema = z
  .object({
    availableAt: z.string().datetime({ offset: true }),
    dueAt: z.string().datetime({ offset: true }).nullable(),
    releaseRule: z.enum(["scheduled", "lesson_completed", "live_ended"]),
  })
  .strict();
export const publishedVersionSchema = z
  .object({
    id: z.string().uuid(),
    versionId: z.string().uuid(),
    draftId: z.string().uuid(),
    version: z.number().int().positive(),
    courseId: z.string().uuid(),
    classId: z.string().uuid().nullable(),
    lessonIds: z.array(z.string().uuid()),
    title: z.string(),
    instructions: z.string(),
    kind: z.enum(["exam", "exercise"]),
    rules: assessmentRulesSchema,
    audience: publicAudienceSchema,
    questions: z.array(publicQuestionSchema),
    createdAt: z.string(),
  })
  .strict();
export type PublishedVersion = z.infer<typeof publishedVersionSchema>;
export type PublicAssessment = PublishedVersion;
export const publishAssessmentSchema = z
  .object({
    draftId: z.string().uuid(),
    expectedRevision: z.number().int().positive(),
    audience: audienceSchema,
  })
  .strict();
export const resultItemSchema = z
  .object({
    questionId: z.string(),
    topic: z.string().optional(),
    awardedPoints: z.number().finite().nonnegative(),
    maxPoints: z.number().finite().positive(),
    correct: z.boolean().nullable(),
    feedback: z.string(),
    correctAnswer: z.string().nullable().optional(),
    explanation: z.string().optional(),
  })
  .strict();
export const releasedResultSchema = z
  .object({
    id: z.string().uuid(),
    attemptId: z.string().uuid(),
    revision: z.number().int().positive(),
    score: z.number().finite().nonnegative(),
    maxScore: z.number().finite().positive(),
    normalizedScore: z.number().finite().min(0).max(10),
    earned: z.number().finite().nonnegative(),
    totalPoints: z.number().finite().positive(),
    correct: z.number().int().nonnegative(),
    incorrect: z.number().int().nonnegative(),
    unanswered: z.number().int().nonnegative(),
    feedback: z.string(),
    items: z.array(resultItemSchema),
    reviewerId: z.string().uuid(),
    analysisVersion: z.number().int().nonnegative(),
    releasedAt: z.string(),
  })
  .strict();
export type ReleasedResult = z.infer<typeof releasedResultSchema>;
export const attemptViewSchema = z
  .object({
    id: z.string().uuid(),
    versionId: z.string().uuid(),
    seq: z.number().int().positive(),
    responses: z.record(z.string().max(20000)),
    revision: z.number().int().positive(),
    startedAt: z.string(),
    deadlineAt: z.string(),
    finishedAt: z.string().nullable(),
    status: z.enum(["active", "submitted"]),
    answered: z.number().int().nonnegative(),
    unanswered: z.number().int().nonnegative(),
    serverNow: z.string(),
    releasedResult: releasedResultSchema.nullable(),
  })
  .strict();
export type AttemptView = z.infer<typeof attemptViewSchema>;
export type ObjectiveGrade = {
  items: {
    questionId: string;
    awardedPoints: number;
    maxPoints: number;
    correct: boolean | null;
  }[];
  earned: number;
  totalPoints: number;
  answered: number;
  unanswered: number;
};
export const gradeProposalSchema = z
  .object({
    id: z.string().uuid(),
    attemptId: z.string().uuid(),
    version: z.number().int().positive(),
    status: z.enum(["processing", "ready", "failed"]),
    items: z.array(
      z
        .object({
          questionId: z.string(),
          awardedPoints: z.number().finite().nonnegative(),
          feedback: z.string(),
          sourceIds: z.array(z.string()),
        })
        .strict(),
    ),
  })
  .strict();
export type GradeProposal = z.infer<typeof gradeProposalSchema>;
export const gradeReleaseSchema = z
  .object({
    attemptId: z.string().uuid(),
    proposalId: z.string().uuid().nullable(),
    expectedRevision: z.number().int().positive(),
    awardedPoints: z
      .record(z.string().min(1).max(100), z.number().finite().min(0).max(10000))
      .refine((value) => Object.keys(value).length > 0 && Object.keys(value).length <= 60),
    feedback: z.string().max(20000),
    justification: z.string().trim().max(10000).optional(),
  })
  .strict();
export const attemptAnalysisPayloadSchema = z
  .object({ attemptId: z.string().uuid(), automationEventId: z.string().uuid().optional() })
  .strict();
export const generationRequestSchema = z
  .object({
    scope: aiScopeSchema.refine((scope) => !!scope.courseId && scope.lessonIds.length > 0),
    action: z.enum(["generate", "regenerate_question", "append_questions", "create_review"]),
    draftId: z.string().uuid().nullable(),
    expectedDraftRevision: z.number().int().positive().nullable(),
    questionId: z.string().min(1).max(100).nullable(),
    title: z.string().trim().min(1).max(300),
    kind: z.enum(["exam", "exercise"]),
    count: z.number().int().min(1).max(60),
    difficulty: z.enum(["easy", "medium", "hard"]),
    rules: assessmentRulesSchema,
    distribution: z
      .array(
        z
          .object({
            kind: questionKindSchema,
            count: z.number().int().min(1).max(60),
            points: z.number().finite().positive().max(10000),
            lessonId: z.string().uuid().nullable(),
            topic: z.string().trim().min(1).max(300).nullable(),
          })
          .strict(),
      )
      .min(1)
      .max(60),
    idempotencyKey: z.string().min(8).max(120),
  })
  .strict()
  .superRefine((r, ctx) => {
    const fail = (message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, message });
    if (r.distribution.reduce((n, item) => n + item.count, 0) !== r.count)
      fail("A distribuição deve somar a quantidade solicitada.");
    if (r.distribution.some((item) => item.lessonId && !r.scope.lessonIds.includes(item.lessonId)))
      fail("Distribuição fora das aulas selecionadas.");
    if (
      r.action === "generate"
        ? r.draftId !== null || r.expectedDraftRevision !== null || r.questionId !== null
        : !r.draftId || !r.expectedDraftRevision
    )
      fail("Selecione a versão atual do rascunho.");
    if (r.action === "regenerate_question" && (!r.questionId || r.count !== 1))
      fail("Selecione uma única questão para regenerar.");
    if (r.action !== "regenerate_question" && r.questionId !== null)
      fail("Esta ação não recebe uma questão isolada.");
    if (r.kind === "exam" && r.rules.maxScore !== 10) fail("Provas usam nota máxima 10.");
  });
export type GenerationRequest = z.infer<typeof generationRequestSchema>;
export const generationJobPayloadSchema = z
  .object({
    request: generationRequestSchema,
    baseDraft: assessmentDraftSchema.nullable(),
    automationEventId: z.string().uuid().optional(),
  })
  .strict();
export const attemptStartSchema = z.object({ versionId: z.string().uuid() }).strict();
export const attemptSaveSchema = z
  .object({
    attemptId: z.string().uuid(),
    expectedRevision: z.number().int().positive(),
    edits: z
      .record(z.string().min(1).max(100), z.string().max(20000))
      .refine((value) => Object.keys(value).length > 0 && Object.keys(value).length <= 60),
  })
  .strict();
export const attemptFinishSchema = z
  .object({ attemptId: z.string().uuid(), expectedRevision: z.number().int().positive() })
  .strict();
export const legacyAttemptWriteSchema = z
  .object({
    assessmentId: z.string().min(1).max(100),
    attemptId: z.string().uuid().nullable(),
    responses: z
      .record(z.string().regex(/^\d{1,2}$/), z.string().max(10000))
      .refine((value) => Object.keys(value).length <= 60),
    finish: z.boolean(),
  })
  .strict()
  .refine((value) => !value.finish || value.attemptId !== null);
export const teacherLibraryQuerySchema = z
  .object({
    courseId: z.string().uuid().optional(),
    lessonId: z.string().uuid().optional(),
    cursor: z.string().uuid().optional(),
    limit: z.number().int().min(1).max(100).default(20),
  })
  .strict();
export const teacherLibrarySchema = z
  .object({
    drafts: z.array(
      z
        .object({
          id: z.string().uuid(),
          title: z.string(),
          state: z.enum(["draft", "in_review", "published", "archived"]),
          revision: z.number().int().positive(),
          courseId: z.string().uuid(),
          classId: z.string().uuid().nullable(),
          lessonIds: z.array(z.string().uuid()),
          publishedVersionId: z.string().uuid().nullable(),
          updatedAt: z.string(),
        })
        .strict(),
    ),
    jobs: z
      .array(
        z
          .object({
            job: aiJobSchema,
            draftId: z.string().uuid().nullable(),
            attemptId: z.string().uuid().nullable(),
          })
          .strict(),
      )
      .max(20),
    nextCursor: z.string().uuid().nullable(),
  })
  .strict();
export type TeacherAssessmentLibrary = z.infer<typeof teacherLibrarySchema>;
export const teacherAttemptsQuerySchema = z
  .object({
    versionId: z.string().uuid(),
    cursor: z.string().uuid().optional(),
    limit: z.number().int().min(1).max(100).default(20),
  })
  .strict();
export const teacherAttemptsPageSchema = z
  .object({
    attempts: z.array(
      z
        .object({
          id: z.string().uuid(),
          versionId: z.string().uuid(),
          studentUserId: z.string().uuid(),
          studentName: z.string(),
          seq: z.number().int().positive(),
          status: z.enum(["active", "submitted"]),
          answered: z.number().int().nonnegative(),
          unanswered: z.number().int().nonnegative(),
          finishedAt: z.string().nullable(),
          released: z.boolean(),
          releasedScore: z.number().finite().nullable(),
        })
        .strict(),
    ),
    nextCursor: z.string().uuid().nullable(),
  })
  .strict();
export type TeacherAttemptsPage = z.infer<typeof teacherAttemptsPageSchema>;
export const studentLibraryQuerySchema = teacherLibraryQuerySchema
  .extend({ versionId: z.string().uuid().optional() })
  .strict();
export const studentActivitySchema = z
  .object({
    id: z.string().uuid(),
    title: z.string(),
    kind: z.enum(["exam", "exercise"]),
    courseId: z.string().uuid(),
    lessonIds: z.array(z.string().uuid()),
    rules: assessmentRulesSchema,
    audience: publicAudienceSchema,
    available: z.boolean(),
    attemptCount: z.number().int().nonnegative(),
    attempts: z
      .array(
        z
          .object({
            id: z.string().uuid(),
            seq: z.number().int().positive(),
            status: z.enum(["active", "submitted"]),
            finishedAt: z.string().nullable(),
            releasedScore: z.number().finite().nullable(),
          })
          .strict(),
      )
      .max(100),
  })
  .strict();
export type StudentActivity = z.infer<typeof studentActivitySchema>;
export const studentLibrarySchema = z
  .object({
    activities: z.array(studentActivitySchema),
    nextCursor: z.string().uuid().nullable(),
    serverNow: z.string(),
    progress: z
      .object({
        releasedCount: z.number().int().nonnegative(),
        averageNormalized: z.number().finite().nullable(),
      })
      .strict(),
  })
  .strict();
export type StudentAssessmentLibrary = z.infer<typeof studentLibrarySchema>;
