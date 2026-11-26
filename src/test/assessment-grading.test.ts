import { randomUUID } from "node:crypto";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  gradeObjectiveQuestions,
  getTeacherGradingContext,
  getReleasedResult,
  releaseGrade,
} from "@/lib/assessments/grading.server";
import { requestAttemptAnalysis } from "@/lib/ai/education.server";
import { saveAssessmentDraft, publishAssessment } from "@/lib/assessments/repository.server";
import {
  startAttempt,
  saveAttemptAnswers,
  finishAttempt,
  getAttempt,
} from "@/lib/assessments/attempts.server";
import { actorFromContext } from "@/lib/ai/policy.server";
import type { AiPolicyContext } from "@/lib/ai/contracts";
import type { AssessmentDraft, QuestionDraft } from "@/lib/assessments/contracts";
import {
  configureLocalServerEnvironment,
  fixtureIds as ids,
  localFixtureClient,
} from "./fixtures/ai-foundation";
import { draftFixture, audienceFixture } from "./fixtures/ai-assessments";
vi.mock("@/lib/ai/dispatch.server", () => ({
  dispatchAiWorkflow: async () => `fixture-analysis-${randomUUID()}`,
}));
vi.mock("@/lib/assessments/deadline-dispatch.server", () => ({
  dispatchAttemptDeadline: async () => `fixture-deadline-${randomUUID()}`,
}));
function essay(points = 3): QuestionDraft {
  const q = draftFixture().questions[0]!;
  return {
    ...q,
    id: randomUUID(),
    kind: "essay",
    options: [],
    points,
    answerKey: {
      ...q.answerKey,
      correctAnswer: null,
      rubric: "Citar a fonte oficial e explicar a relação com a resposta.",
    },
  };
}
function objectiveDraft() {
  const d = draftFixture(),
    q = d.questions[0]!;
  d.questions = [
    q,
    {
      ...q,
      id: randomUUID(),
      kind: "short_answer",
      options: [],
      points: 7,
      answerKey: { ...q.answerKey, correctAnswer: null, acceptedAnswers: ["ação"] },
    },
  ];
  return d;
}
describe.skipIf(!process.env["VYRON_TEST_DATABASE_URL"])(
  "authoritative grading and human release",
  () => {
    let teacher: AiPolicyContext, student: AiPolicyContext, admin: AiPolicyContext;
    beforeAll(async () => {
      await configureLocalServerEnvironment();
      const ctx = async (userId: string): Promise<AiPolicyContext> => {
        const supabase = await localFixtureClient(userId);
        return {
          actor: await actorFromContext({ userId, supabase }),
          supabase,
          execution: { mode: "session" },
        };
      };
      [teacher, student, admin] = await Promise.all([
        ctx(ids.teacher),
        ctx(ids.studentA),
        ctx(ids.admin),
      ]);
    });
    async function submitted(draft: AssessmentDraft, responses: Record<string, string>) {
      const saved = await saveAssessmentDraft(teacher, draft),
        version = await publishAssessment(teacher, {
          draftId: saved.id,
          expectedRevision: saved.revision,
          audience: audienceFixture(),
        });
      let attempt = await startAttempt(student, version.id);
      if (Object.keys(responses).length)
        attempt = await saveAttemptAnswers(student, {
          attemptId: attempt.id,
          expectedRevision: attempt.revision,
          edits: responses,
        });
      return {
        version,
        attempt: await finishAttempt(student, {
          attemptId: attempt.id,
          expectedRevision: attempt.revision,
        }),
      };
    }
    it("grades MC/TF/short answers deterministically, preserves accents and counts blanks", async () => {
      const d = draftFixture(),
        base = d.questions[0]!;
      d.questions = [
        base,
        {
          ...base,
          id: randomUUID(),
          kind: "true_false",
          options: ["Verdadeiro", "Falso"],
          points: 2,
          answerKey: { ...base.answerKey, correctAnswer: "Verdadeiro" },
        },
        {
          ...base,
          id: randomUUID(),
          kind: "short_answer",
          options: [],
          points: 2,
          answerKey: { ...base.answerKey, correctAnswer: null, acceptedAnswers: ["ação"] },
        },
        essay(3),
      ];
      const { version } = await submitted(d, { [base.id]: "Official source A" });
      const blank = await gradeObjectiveQuestions(version.id, { [base.id]: "Official source A" });
      expect(blank).toMatchObject({ earned: 3, totalPoints: 10, answered: 1, unanswered: 3 });
      const grade = await gradeObjectiveQuestions(version.id, {
        [base.id]: "Official source A",
        [d.questions[1]!.id]: "Falso",
        [d.questions[2]!.id]: " AC\u0327A\u0303O  ",
        [d.questions[3]!.id]: "Explicação a revisar",
      });
      expect(grade.earned).toBe(5);
      expect(grade.items[1]?.awardedPoints).toBe(0);
      expect(grade.items[3]?.correct).toBeNull();
      expect(
        (await gradeObjectiveQuestions(version.id, { [d.questions[2]!.id]: "acao" })).earned,
      ).toBe(0);
    });
    it("releases 3/10 only by a teacher and keeps detailed answers gated by remaining attempts", async () => {
      const d = objectiveDraft(),
        { version, attempt } = await submitted(d, { [d.questions[0]!.id]: "Official source A" });
      expect(await getReleasedResult(student, attempt.id)).toBeNull();
      expect((await getAttempt(student, attempt.id)).releasedResult).toBeNull();
      const input = {
        attemptId: attempt.id,
        proposalId: null,
        expectedRevision: attempt.revision,
        awardedPoints: { [d.questions[0]!.id]: 3, [d.questions[1]!.id]: 0 },
        feedback: "Correção confirmada pelo professor.",
      };
      await expect(releaseGrade(student, input)).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(
        releaseGrade({ ...teacher, execution: { mode: "worker", jobId: randomUUID() } }, input),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      const approved = await Promise.all([
        releaseGrade(teacher, input),
        releaseGrade(teacher, input),
      ]);
      expect(approved[0]?.id).toBe(approved[1]?.id);
      expect(approved[0]).toMatchObject({
        score: 3,
        normalizedScore: 3,
        maxScore: 10,
        earned: 3,
        totalPoints: 10,
        correct: 1,
        incorrect: 0,
        unanswered: 1,
        reviewerId: ids.teacher,
        analysisVersion: 0,
      });
      const released = await getReleasedResult(student, attempt.id);
      expect(released?.items).toEqual([]);
      expect((await getAttempt(student, attempt.id)).releasedResult?.id).toBe(released?.id);
      const raw = await student.supabase
        .from("assessment_grade_reviews")
        .select("*")
        .eq("attempt_id", attempt.id);
      expect(raw.error).toBeNull();
      expect(raw.data).toEqual([]);
      expect(
        (
          await teacher.supabase
            .from("assessment_grade_reviews")
            .select("id")
            .eq("attempt_id", attempt.id)
        ).data,
      ).toHaveLength(1);
      const privileged = await localFixtureClient(ids.admin, "service_role");
      expect(
        (
          await privileged
            .from("assessment_grade_reviews")
            .update({ doc: {} })
            .eq("id", approved[0]!.id)
        ).error?.message,
      ).toBe("CONFLICT");
      const next = await startAttempt(student, version.id);
      await finishAttempt(student, { attemptId: next.id, expectedRevision: next.revision });
      expect((await getReleasedResult(student, attempt.id))?.items[0]?.correctAnswer).toBe(
        "Official source A",
      );
      await expect(getTeacherGradingContext(student, attempt.id)).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
    });
    it("rejects NaN, excessive points, nonzero blank answers and unjustified objective changes", async () => {
      const d = objectiveDraft(),
        { attempt } = await submitted(d, { [d.questions[0]!.id]: "Outra fonte" });
      const input = {
        attemptId: attempt.id,
        proposalId: null,
        expectedRevision: attempt.revision,
        awardedPoints: { [d.questions[0]!.id]: 0, [d.questions[1]!.id]: 0 },
        feedback: "",
      };
      for (const awardedPoints of [
        { ...input.awardedPoints, [d.questions[0]!.id]: NaN },
        { ...input.awardedPoints, [d.questions[0]!.id]: 4 },
        { ...input.awardedPoints, [d.questions[1]!.id]: 1 },
        { ...input.awardedPoints, [d.questions[0]!.id]: 3 },
      ])
        await expect(releaseGrade(teacher, { ...input, awardedPoints })).rejects.toMatchObject({
          code: "INVALID_INPUT",
        });
    });
    it("counts Unicode whitespace as a blank and keeps its points at zero", async () => {
      const d = objectiveDraft(),
        { attempt } = await submitted(d, {
          [d.questions[0]!.id]: "Official source A",
          [d.questions[1]!.id]: "\u00a0\u2003\n",
        });
      expect(attempt.answered).toBe(1);
      expect(attempt.unanswered).toBe(1);
      await expect(
        releaseGrade(teacher, {
          attemptId: attempt.id,
          proposalId: null,
          expectedRevision: attempt.revision,
          awardedPoints: { [d.questions[0]!.id]: 3, [d.questions[1]!.id]: 1 },
          feedback: "",
          justification: "não pode pontuar resposta vazia",
        }),
      ).rejects.toMatchObject({ code: "INVALID_INPUT" });
    });
    it("freezes published private content as well as the public version and answer keys", async () => {
      const d = objectiveDraft(),
        { version } = await submitted(d, { [d.questions[0]!.id]: "Official source A" });
      const service = await localFixtureClient(ids.admin, "service_role"),
        row = await service
          .from("assessment_drafts")
          .select("doc")
          .eq("id", version.draftId)
          .single();
      const original = row.data!.doc as unknown as AssessmentDraft;
      try {
        const changed = await service
          .from("assessment_drafts")
          .update({ doc: { ...original, title: "Alteração indevida" } })
          .eq("id", version.draftId);
        expect(changed.error?.message).toBe("CONFLICT");
      } finally {
        await service.from("assessment_drafts").update({ doc: original }).eq("id", version.draftId);
      }
      expect(
        (await gradeObjectiveQuestions(version.id, { [d.questions[0]!.id]: "Official source A" }))
          .earned,
      ).toBe(3);
    });
    describe("private rubric proposals", () => {
      let calls = 0,
        outputs: { status?: number; body: unknown }[];
      beforeEach(async () => {
        const { getAiConfig, saveAiConfig, replaceProviderSecret } =
          await import("@/lib/ai/config.server");
        await replaceProviderSecret(admin, {
          provider: "openai",
          secret: "fixture-grading-secret",
        });
        const old = await getAiConfig(admin);
        const config = await saveAiConfig(admin, {
          expectedVersion: old.version,
          patch: {
            enabled: false,
            generation: { provider: "openai", model: "fixture-grading" },
            embeddings: { provider: "openai", model: "fixture-embedding", dimension: 2 },
            limits: {
              ...old.limits,
              globalDailyRequests: 100000,
              userDailyRequests: 100000,
              requestsPerMinute: 10000,
              maxConcurrent: 10,
              maxInputTokens: 100000,
              maxOutputTokens: 1000,
              dailyBudgetMicros: null,
            },
            permissions: { ...old.permissions, analyze_attempt: true },
          },
        });
        const service = await localFixtureClient(ids.admin, "service_role");
        expect(
          (
            await service.rpc("ai_record_connection", {
              p_actor: ids.admin,
              p_version: config.version,
              p_connection: {
                status: "ok",
                configVersion: config.version,
                testedAt: new Date().toISOString(),
                errorCode: null,
                structuredOutput: true,
                tools: true,
                embeddings: true,
                temperature: false,
              },
            })
          ).error,
        ).toBeNull();
        await saveAiConfig(admin, { expectedVersion: config.version, patch: { enabled: true } });
        calls = 0;
        outputs = [];
        const network = globalThis.fetch;
        vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
          const url = new URL(input instanceof Request ? input.url : String(input));
          if (url.hostname !== "api.openai.com") return network(input, init);
          calls++;
          const response = outputs.shift();
          if (!response) throw Error("Unexpected model call");
          if (response.status)
            return Response.json(
              { error: { message: "provider-secret-sentinel" } },
              { status: response.status },
            );
          return Response.json({
            id: "resp_grading",
            created_at: 1000,
            model: "fixture-grading",
            output: [
              {
                type: "message",
                id: "msg_1",
                role: "assistant",
                content: [
                  { type: "output_text", text: JSON.stringify(response.body), annotations: [] },
                ],
              },
            ],
            usage: {
              input_tokens: 80,
              output_tokens: 30,
              input_tokens_details: { cached_tokens: 0 },
              output_tokens_details: { reasoning_tokens: 0 },
            },
          });
        });
      });
      afterEach(async () => {
        vi.unstubAllGlobals();
        const { getAiConfig, saveAiConfig } = await import("@/lib/ai/config.server");
        const config = await getAiConfig(admin);
        await saveAiConfig(admin, { expectedVersion: config.version, patch: { enabled: false } });
      });
      it("creates an objective proposal with zero model calls and preserves an already released result during reanalysis", async () => {
        const d = objectiveDraft(),
          { attempt } = await submitted(d, { [d.questions[0]!.id]: "Official source A" });
        const { runAiJob } = await import("@/lib/ai/jobs.server");
        const job = await requestAttemptAnalysis(teacher, attempt.id);
        await runAiJob(job.id);
        expect(calls).toBe(0);
        const context = await getTeacherGradingContext(teacher, attempt.id),
          proposal = context.proposals[0]!;
        expect(proposal.status).toBe("ready");
        const service = await localFixtureClient(ids.admin, "service_role");
        expect(
          (
            await service
              .from("assessment_grade_analyses")
              .update({ status: "processing" })
              .eq("id", proposal.id)
          ).error?.message,
        ).toBe("CONFLICT");
        expect(
          (
            await service
              .from("assessment_grade_items")
              .update({ awarded_points: 0 })
              .eq("analysis_id", proposal.id)
          ).error?.message,
        ).toBe("CONFLICT");
        expect(await getReleasedResult(student, attempt.id)).toBeNull();
        expect(
          (
            await student.supabase
              .from("assessment_grade_analyses")
              .select("*")
              .eq("attempt_id", attempt.id)
          ).data,
        ).toEqual([]);
        const result = await releaseGrade(teacher, {
          attemptId: attempt.id,
          proposalId: proposal.id,
          expectedRevision: attempt.revision,
          awardedPoints: Object.fromEntries(
            proposal.items.map((item) => [item.questionId, item.awardedPoints]),
          ),
          feedback: "Revisão aprovada.",
        });
        const again = await requestAttemptAnalysis(teacher, attempt.id);
        await runAiJob(again.id);
        expect((await getReleasedResult(student, attempt.id))?.id).toBe(result.id);
        expect(calls).toBe(0);
      });
      it("resumes only missing essay items after a transient failure and requires justification for adjustment", async () => {
        const d = draftFixture();
        d.questions.push(essay(3), essay(4));
        const { attempt } = await submitted(d, {
          [d.questions[0]!.id]: "Official source A",
          [d.questions[1]!.id]: "Explicação um.",
          [d.questions[2]!.id]: "Explicação dois.",
        });
        const item = (index: number, awardedPoints: number) => ({
          questionId: d.questions[index]!.id,
          awardedPoints,
          feedback: "A relação com a fonte precisa de desenvolvimento.",
          sourceIds: d.questions[index]!.sourceIds,
        });
        outputs = [{ body: item(1, 1) }, { status: 503, body: {} }, { body: item(2, 2) }];
        const job = await requestAttemptAnalysis(teacher, attempt.id),
          { runAiJob } = await import("@/lib/ai/jobs.server");
        await expect(runAiJob(job.id)).rejects.toMatchObject({ code: "PROVIDER_UNAVAILABLE" });
        expect((await getTeacherGradingContext(teacher, attempt.id)).proposals[0]).toMatchObject({
          status: "processing",
          items: expect.arrayContaining([
            expect.objectContaining({ questionId: d.questions[1]!.id, awardedPoints: 1 }),
          ]),
        });
        expect(await getReleasedResult(student, attempt.id)).toBeNull();
        await runAiJob(job.id);
        expect(calls).toBe(3);
        const proposal = (await getTeacherGradingContext(teacher, attempt.id)).proposals[0]!;
        expect(proposal.status).toBe("ready");
        expect(proposal.items).toHaveLength(3);
        const input = {
          attemptId: attempt.id,
          proposalId: proposal.id,
          expectedRevision: attempt.revision,
          awardedPoints: {
            [d.questions[0]!.id]: 3,
            [d.questions[1]!.id]: 2,
            [d.questions[2]!.id]: 2,
          },
          feedback: "Correção revisada.",
        };
        await expect(releaseGrade(teacher, input)).rejects.toMatchObject({ code: "INVALID_INPUT" });
        expect(
          await releaseGrade(teacher, {
            ...input,
            justification: "Resposta atende também ao segundo critério da rubrica.",
          }),
        ).toMatchObject({ score: 7, normalizedScore: 7, analysisVersion: proposal.version });
      });
      it("rejects a rubric score above maximum and never exposes the partial proposal", async () => {
        const d = draftFixture();
        d.questions = [essay(10)];
        const { attempt } = await submitted(d, { [d.questions[0]!.id]: "Minha explicação." }),
          { runAiJob } = await import("@/lib/ai/jobs.server");
        const valid = {
          questionId: d.questions[0]!.id,
          awardedPoints: 5,
          feedback: "Sugestão",
          sourceIds: d.questions[0]!.sourceIds,
        };
        for (const body of [
          { ...valid, awardedPoints: 11 },
          { ...valid, sourceIds: ["invented-source"] },
          { ...valid, questionId: "another-question" },
        ]) {
          outputs = [{ body }];
          const job = await requestAttemptAnalysis(teacher, attempt.id);
          await expect(runAiJob(job.id)).rejects.toMatchObject({ code: "INVALID_OUTPUT" });
          expect(await getReleasedResult(student, attempt.id)).toBeNull();
          expect((await getAttempt(student, attempt.id)).releasedResult).toBeNull();
        }
      });
      it("keeps manual correction available after quota interrupts a partial analysis", async () => {
        const d = draftFixture();
        d.questions.push(essay(3), essay(4));
        const { attempt } = await submitted(d, {
          [d.questions[0]!.id]: "Official source A",
          [d.questions[1]!.id]: "Resposta um.",
          [d.questions[2]!.id]: "Resposta dois.",
        });
        const service = await localFixtureClient(ids.admin, "service_role"),
          { usageDay } = await import("@/lib/ai/usage.server");
        const usage = await service
          .from("ai_usage_reservations")
          .select("id", { count: "exact", head: true })
          .eq("usage_day", usageDay(new Date().toISOString()))
          .neq("status", "released");
        expect(usage.error).toBeNull();
        const { getAiConfig, saveAiConfig } = await import("@/lib/ai/config.server"),
          config = await getAiConfig(admin);
        await saveAiConfig(admin, {
          expectedVersion: config.version,
          patch: { limits: { ...config.limits, globalDailyRequests: usage.count! + 1 } },
        });
        outputs = [
          {
            body: {
              questionId: d.questions[1]!.id,
              awardedPoints: 1,
              feedback: "Primeiro item.",
              sourceIds: d.questions[1]!.sourceIds,
            },
          },
        ];
        const job = await requestAttemptAnalysis(teacher, attempt.id),
          { runAiJob } = await import("@/lib/ai/jobs.server");
        await expect(runAiJob(job.id)).rejects.toMatchObject({ code: "LIMIT_REACHED" });
        expect(calls).toBe(1);
        expect((await getTeacherGradingContext(teacher, attempt.id)).proposals[0]?.status).toBe(
          "failed",
        );
        expect(await getReleasedResult(student, attempt.id)).toBeNull();
        const approved = await releaseGrade(teacher, {
          attemptId: attempt.id,
          proposalId: null,
          expectedRevision: attempt.revision,
          awardedPoints: {
            [d.questions[0]!.id]: 3,
            [d.questions[1]!.id]: 1,
            [d.questions[2]!.id]: 2,
          },
          feedback: "Correção manual completa.",
        });
        expect(approved.score).toBe(6);
        expect(calls).toBe(1);
      });
    });
  },
);
