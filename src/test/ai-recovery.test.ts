import { randomUUID } from "node:crypto";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { reconcileAiJob, getAiJob, runAiJob } from "@/lib/ai/jobs.server";
import { recoverPendingAiEvents, dispatchAiEvent } from "@/lib/ai/automation.server";
import { getAiConfig, saveAiConfig } from "@/lib/ai/config.server";
import {
  getGenerationSources,
  requestAssessmentGeneration,
  requestAttemptAnalysis,
  lessonTextSource,
} from "@/lib/ai/education.server";
import {
  getTeacherAssessment,
  saveAssessmentDraft,
  publishAssessment,
} from "@/lib/assessments/repository.server";
import { startAttempt, saveAttemptAnswers, finishAttempt } from "@/lib/assessments/attempts.server";
import { getTeacherGradingContext } from "@/lib/assessments/grading.server";
import { saveCatalogEntity } from "@/lib/academy/catalog.server";
import {
  createSupportConversation,
  sendSupportMessage,
  getSupportConversation,
} from "@/lib/support/conversation.server";
import { supportFixture, configureSupportAi } from "./fixtures/ai-support-context";
import { draftFixture, audienceFixture } from "./fixtures/ai-assessments";
import type { GenerationRequest } from "@/lib/assessments/contracts";
import { reserveUsage, setAiModelPrice } from "@/lib/ai/usage.server";
import { authorizeAiAction } from "@/lib/ai/policy.server";
const dispatch = vi.hoisted(() => ({ job: vi.fn(), event: vi.fn() }));
vi.mock("@/lib/assessments/deadline-dispatch.server", () => ({
  dispatchAttemptDeadline: async () => `fixture-${randomUUID()}`,
}));
vi.mock("@/lib/ai/dispatch.server", () => ({
  dispatchAiWorkflow: dispatch.job,
  aiWorkflowState: async () => "failed",
}));
vi.mock("@/lib/ai/event-dispatch.server", () => ({
  dispatchAiEventWorkflow: dispatch.event,
  aiEventWorkflowState: async () => "failed",
}));
describe.skipIf(!process.env["VYRON_TEST_DATABASE_URL"])(
  "bounded AI recovery and execution fencing",
  () => {
    let fixture: Awaited<ReturnType<typeof supportFixture>>,
      calls: number,
      failCount: number,
      httpStatus: number,
      mode: "generation" | "grade" | "chat",
      invalid: boolean,
      sourceIds: string[],
      questionId: string;
    let duringResponse: (() => Promise<void>) | null, loseFinish: boolean;
    beforeAll(async () => {
      fixture = await supportFixture();
    });
    beforeEach(async () => {
      const config = await configureSupportAi(fixture.admin);
      await saveAiConfig(fixture.admin, {
        expectedVersion: config.version,
        patch: {
          permissions: {
            ...config.permissions,
            generate_exam: true,
            generate_exercise: true,
            analyze_attempt: true,
          },
          automations: { onLessonPublished: false, onLiveEnded: false, onAttemptSubmitted: false },
        },
      });
      calls = 0;
      failCount = 0;
      httpStatus = 503;
      invalid = false;
      mode = "generation";
      questionId = "";
      duringResponse = null;
      loseFinish = false;
      sourceIds = (
        await getGenerationSources(fixture.teacher, {
          courseId: fixture.lesson.courseId,
          lessonIds: [fixture.lesson.id],
        })
      ).map((row) => row.id);
      dispatch.job.mockReset().mockImplementation(async () => `fixture-job-${randomUUID()}`);
      dispatch.event.mockReset().mockImplementation(async () => `fixture-event-${randomUUID()}`);
      const network = globalThis.fetch;
      vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(input instanceof Request ? input.url : String(input));
        if (
          loseFinish &&
          url.hostname === "127.0.0.1" &&
          url.pathname.endsWith("/rpc/ai_finish_job")
        ) {
          loseFinish = false;
          return Response.json({ message: "fixture finish unavailable" }, { status: 503 });
        }
        if (url.hostname !== "api.openai.com") return network(input, init);
        const currentCall = ++calls;
        if (failCount-- > 0)
          return Response.json(
            { error: { message: "PRIVATE_PROVIDER_FAILURE_DETAIL", type: "server_error" } },
            { status: httpStatus },
          );
        if (duringResponse) {
          const callback = duringResponse;
          duringResponse = null;
          await callback();
        }
        const question = {
          ...draftFixture().questions[0]!,
          points: 1,
          sourceIds,
          q: `WORKER_RESPONSE_${currentCall}`,
        };
        const data = invalid
          ? { invented: "INVALID_OUTPUT_SENTINEL" }
          : mode === "grade"
            ? {
                questionId,
                awardedPoints: 2,
                feedback: `WORKER_RESPONSE_${currentCall}`,
                sourceIds,
              }
            : mode === "chat"
              ? { references: [], sections: [], insufficient: true, offerHuman: true }
              : { questions: [question] };
        return Response.json({
          id: `resp_recovery_${currentCall}`,
          created_at: 1000,
          model: "fixture-support-generation",
          output: [
            {
              type: "message",
              id: `msg_${currentCall}`,
              role: "assistant",
              content: [{ type: "output_text", text: JSON.stringify(data), annotations: [] }],
            },
          ],
          usage: {
            input_tokens: 120,
            output_tokens: 60,
            input_tokens_details: { cached_tokens: 0 },
            output_tokens_details: { reasoning_tokens: 0 },
          },
        });
      });
    });
    afterEach(async () => {
      vi.unstubAllGlobals();
      const config = await getAiConfig(fixture.admin);
      await saveAiConfig(fixture.admin, {
        expectedVersion: config.version,
        patch: {
          enabled: false,
          automations: { onLessonPublished: false, onLiveEnded: false, onAttemptSubmitted: false },
        },
      });
    });
    function request(): GenerationRequest {
      return {
        scope: {
          courseId: fixture.lesson.courseId,
          classId: fixture.lesson.classId!,
          lessonIds: [fixture.lesson.id],
        },
        action: "generate",
        draftId: null,
        expectedDraftRevision: null,
        questionId: null,
        title: "Recuperação de rascunho",
        kind: "exam",
        count: 1,
        difficulty: "easy",
        rules: draftFixture().rules,
        distribution: [
          {
            kind: "multiple_choice",
            count: 1,
            points: 1,
            lessonId: fixture.lesson.id,
            topic: null,
          },
        ],
        idempotencyKey: randomUUID(),
      };
    }
    const expire = async (jobId: string) => {
      expect(
        (
          await fixture.service
            .from("ai_jobs")
            .update({
              lease_expires_at: "2000-01-01T00:00:00Z",
              dispatch_expires_at: "2000-01-01T00:00:00Z",
            })
            .eq("id", jobId)
        ).error,
      ).toBeNull();
    };
    const drafts = async (jobId: string) =>
      (
        await fixture.service
          .from("assessment_drafts")
          .select("id")
          .contains("doc", { origin: { jobId } })
      ).data;
    const usage = async (jobId: string) =>
      (
        await fixture.service
          .from("ai_usage_events")
          .select("input_tokens,output_tokens,status,error_code")
          .like("request_id", `${jobId}:%`)
      ).data;
    function holdFirstResponse() {
      let release!: () => void, entered!: () => void;
      const started = new Promise<void>((resolve) => {
          entered = resolve;
        }),
        gate = new Promise<void>((resolve) => {
          release = resolve;
        });
      duringResponse = async () => {
        entered();
        await gate;
      };
      return { started, release: () => release() };
    }
    it("recovers an unconfirmed first start without duplicating the saved draft", async () => {
      dispatch.job.mockRejectedValueOnce(Error("unconfirmed local start"));
      const queued = await requestAssessmentGeneration(fixture.teacher, request());
      expect(queued.runId).toBeNull();
      await expire(queued.id);
      expect((await reconcileAiJob(fixture.teacher, queued.id)).runId).toMatch(/^fixture-job-/);
      await runAiJob(queued.id);
      expect((await reconcileAiJob(fixture.teacher, queued.id)).status).toBe("succeeded");
      expect(await drafts(queued.id)).toHaveLength(1);
      expect(calls).toBe(1);
      await expect(reconcileAiJob(fixture.student, queued.id)).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
    });
    it("recovers a committed event whose workflow start was not confirmed, within current course responsibility", async () => {
      const config = await getAiConfig(fixture.admin);
      await saveAiConfig(fixture.admin, {
        expectedVersion: config.version,
        patch: { automations: { ...config.automations, onLessonPublished: true } },
      });
      dispatch.event.mockRejectedValueOnce(Error("unconfirmed event start"));
      const id = randomUUID();
      await saveCatalogEntity(fixture.teacher, {
        entity: "lesson",
        expectedRevision: 0,
        record: { ...fixture.lesson, id, kind: "recorded", status: "published" },
      });
      const event = (
        await fixture.service
          .from("ai_domain_events")
          .select("id,run_id")
          .eq("entity_id", id)
          .single()
      ).data!;
      expect(event.run_id).toBeNull();
      await fixture.service
        .from("ai_domain_events")
        .update({ dispatch_expires_at: "2000-01-01T00:00:00Z" })
        .eq("id", event.id);
      expect(
        (
          await recoverPendingAiEvents(fixture.teacher, {
            courseId: fixture.lesson.courseId,
            limit: 20,
          })
        ).resumed,
      ).toContain(event.id);
      expect(
        (
          await fixture.service
            .from("ai_domain_events")
            .select("run_id")
            .eq("id", event.id)
            .single()
        ).data!.run_id,
      ).toMatch(/^fixture-event-/);
      await expect(
        recoverPendingAiEvents(fixture.student, { courseId: fixture.lesson.courseId, limit: 20 }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    });
    it("fences a stale generation before it writes while another execution owns the running job", async () => {
      const queued = await requestAssessmentGeneration(fixture.teacher, request()),
        hold = holdFirstResponse(),
        old = runAiJob(queued.id);
      await hold.started;
      await expire(queued.id);
      expect((await fixture.service.rpc("ai_claim_job", { p_id: queued.id })).error).toBeNull();
      hold.release();
      await expect(old).rejects.toMatchObject({ code: "CONFLICT" });
      expect(await drafts(queued.id)).toHaveLength(0);
      await expire(queued.id);
      await runAiJob(queued.id);
      const job = await getAiJob(fixture.teacher, queued.id),
        saved = await getTeacherAssessment(
          fixture.teacher,
          job.resultRef!.replace("assessment:", ""),
        );
      expect(saved.questions[0]!.q).toBe("WORKER_RESPONSE_2");
      expect(await drafts(queued.id)).toHaveLength(1);
      expect(calls).toBe(2);
      expect(await usage(queued.id)).toHaveLength(2);
    }, 15000);
    async function essay() {
      const draft = draftFixture(),
        source = lessonTextSource(
          fixture.lesson.id,
          fixture.lesson.version,
          "body",
          fixture.lesson.body,
        )!;
      Object.assign(draft, {
        courseId: fixture.lesson.courseId,
        classId: fixture.lesson.classId,
        lessonIds: [fixture.lesson.id],
        sources: [source],
      });
      Object.assign(draft.questions[0]!, {
        kind: "essay",
        options: [],
        sourceIds: [source.id],
        answerKey: {
          ...draft.questions[0]!.answerKey,
          correctAnswer: null,
          rubric: "Explique o saldo com entradas e saídas.",
        },
      });
      questionId = draft.questions[0]!.id;
      const saved = await saveAssessmentDraft(fixture.teacher, draft),
        version = await publishAssessment(fixture.teacher, {
          draftId: saved.id,
          expectedRevision: saved.revision,
          audience: { ...audienceFixture(), studentIds: [fixture.student.actor.userId] },
        });
      let attempt = await startAttempt(fixture.student, version.id);
      attempt = await saveAttemptAnswers(fixture.student, {
        attemptId: attempt.id,
        expectedRevision: attempt.revision,
        edits: { [questionId]: "O saldo resulta das entradas e saídas." },
      });
      return finishAttempt(fixture.student, {
        attemptId: attempt.id,
        expectedRevision: attempt.revision,
      });
    }
    it("fences a stale essay item without confirming a proposal or releasing a grade", async () => {
      const attempt = await essay();
      mode = "grade";
      const queued = await requestAttemptAnalysis(fixture.teacher, attempt.id),
        hold = holdFirstResponse(),
        old = runAiJob(queued.id);
      await hold.started;
      await expire(queued.id);
      expect((await fixture.service.rpc("ai_claim_job", { p_id: queued.id })).error).toBeNull();
      hold.release();
      await expect(old).rejects.toMatchObject({ code: "CONFLICT" });
      const before = await getTeacherGradingContext(fixture.teacher, attempt.id);
      expect(before.proposals[0]!.items.some((item) => item.questionId === questionId)).toBe(false);
      expect(before.attempt.releasedResult).toBeNull();
      await expire(queued.id);
      await runAiJob(queued.id);
      const after = await getTeacherGradingContext(fixture.teacher, attempt.id);
      expect(after.proposals[0]!.status).toBe("ready");
      expect(after.proposals[0]!.items[0]!.feedback).toBe("WORKER_RESPONSE_2");
      expect(after.attempt.releasedResult).toBeNull();
    }, 15000);
    it.each([429, 503])(
      "bounds and meters transient HTTP %s retries independently",
      async (status) => {
        httpStatus = status;
        failCount = 2;
        const queued = await requestAssessmentGeneration(fixture.teacher, request());
        for (let attempt = 0; attempt < 2; attempt++) {
          await expect(runAiJob(queued.id)).rejects.toMatchObject({ code: "PROVIDER_UNAVAILABLE" });
          await reconcileAiJob(fixture.teacher, queued.id);
        }
        await runAiJob(queued.id);
        expect((await getAiJob(fixture.teacher, queued.id)).attemptCount).toBe(3);
        expect(calls).toBe(3);
        expect(await usage(queued.id)).toHaveLength(3);
        expect(await drafts(queued.id)).toHaveLength(1);
        await runAiJob(queued.id);
        expect(calls).toBe(3);
      },
      15000,
    );
    it("never resets the attempt budget after three failures or retries a permanent invalid output", async () => {
      failCount = 3;
      const failed = await requestAssessmentGeneration(fixture.teacher, request());
      for (let attempt = 0; attempt < 3; attempt++) {
        await expect(runAiJob(failed.id)).rejects.toMatchObject({ code: "PROVIDER_UNAVAILABLE" });
        await reconcileAiJob(fixture.teacher, failed.id);
      }
      expect(await reconcileAiJob(fixture.teacher, failed.id)).toMatchObject({
        status: "failed",
        attemptCount: 3,
      });
      expect(calls).toBe(3);
      failCount = 0;
      invalid = true;
      const invalidJob = await requestAssessmentGeneration(fixture.teacher, request());
      await expect(runAiJob(invalidJob.id)).rejects.toMatchObject({ code: "INVALID_OUTPUT" });
      expect(await reconcileAiJob(fixture.teacher, invalidJob.id)).toMatchObject({
        status: "failed",
        attemptCount: 1,
      });
      expect(calls).toBe(4);
      expect(await drafts(invalidJob.id)).toHaveLength(0);
    }, 15000);
    it("cancels a pending automatic job after the automation is disabled while manual generation remains available", async () => {
      const config = await getAiConfig(fixture.admin);
      await saveAiConfig(fixture.admin, {
        expectedVersion: config.version,
        patch: { automations: { ...config.automations, onLessonPublished: true } },
      });
      const id = randomUUID();
      await saveCatalogEntity(fixture.teacher, {
        entity: "lesson",
        expectedRevision: 0,
        record: { ...fixture.lesson, id, kind: "recorded", status: "published" },
      });
      const event = (
          await fixture.service.from("ai_domain_events").select("id").eq("entity_id", id).single()
        ).data!,
        automatic = await dispatchAiEvent(event.id);
      const current = await getAiConfig(fixture.admin);
      await saveAiConfig(fixture.admin, {
        expectedVersion: current.version,
        patch: { automations: { ...current.automations, onLessonPublished: false } },
      });
      expect((await reconcileAiJob(fixture.teacher, automatic.jobId!)).status).toBe("cancelled");
      expect(calls).toBe(0);
      const manual = await requestAssessmentGeneration(fixture.teacher, request());
      await runAiJob(manual.id);
      expect(calls).toBe(1);
      expect(await drafts(manual.id)).toHaveLength(1);
    });
    it("records actual usage but blocks the result when the generation tool is disabled in flight", async () => {
      const queued = await requestAssessmentGeneration(fixture.teacher, request());
      duringResponse = async () => {
        const config = await getAiConfig(fixture.admin);
        await saveAiConfig(fixture.admin, {
          expectedVersion: config.version,
          patch: { permissions: { ...config.permissions, generate_exam: false } },
        });
      };
      await expect(runAiJob(queued.id)).rejects.toMatchObject({ code: "TOOL_DISABLED" });
      expect(await drafts(queued.id)).toHaveLength(0);
      expect(await usage(queued.id)).toMatchObject([{ input_tokens: 120, output_tokens: 60 }]);
    });
    it("blocks a scoped support answer if enrollment is revoked during the physical call", async () => {
      mode = "chat";
      const conversation = await createSupportConversation(fixture.student, {
          courseId: fixture.lesson.courseId,
          lessonIds: [fixture.lesson.id],
        }),
        sent = await sendSupportMessage(fixture.student, {
          conversationId: conversation.id,
          text: "Informação ainda não registrada",
          idempotencyKey: randomUUID(),
        });
      let revision = 0;
      duringResponse = async () => {
        const row = (
          await fixture.service
            .from("academy_course_enrollments")
            .select("revision")
            .eq("id", fixture.enrollment.id)
            .single()
        ).data!;
        const saved = await saveCatalogEntity(fixture.admin, {
          entity: "enrollment",
          expectedRevision: row.revision,
          record: { ...fixture.enrollment, status: "suspended" },
        });
        revision = "revision" in saved ? saved.revision : 0;
      };
      try {
        await expect(runAiJob(sent.job.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
        expect(
          (
            await fixture.service
              .from("ai_messages")
              .select("id")
              .eq("conversation_id", conversation.id)
              .eq("role", "assistant")
          ).data,
        ).toEqual([]);
        expect(await usage(sent.job.id)).toMatchObject([{ input_tokens: 120, output_tokens: 60 }]);
      } finally {
        if (revision)
          await saveCatalogEntity(fixture.admin, {
            entity: "enrollment",
            expectedRevision: revision,
            record: { ...fixture.enrollment, status: "active" },
          });
      }
      expect(
        (await getSupportConversation(fixture.student, conversation.id)).messages,
      ).toHaveLength(1);
    });
    it("recovers an expired started call as unknown usage, preserves its monetary hold and releases only an unused reservation", async () => {
      const config = await getAiConfig(fixture.admin);
      await setAiModelPrice(fixture.admin, {
        provider: config.generation.provider,
        model: config.generation.model,
        currency: "USD",
        inputMicrosPerMillion: 1000000,
        outputMicrosPerMillion: 2000000,
        source: "manual",
      });
      const queued = await requestAssessmentGeneration(fixture.teacher, request()),
        claimed = await fixture.service.rpc("ai_claim_job", { p_id: queued.id });
      expect(claimed.error).toBeNull();
      const token = (claimed.data as { token: string }).token,
        ctx = {
          ...fixture.teacher,
          supabase: fixture.service,
          execution: { mode: "worker" as const, jobId: queued.id, token },
        };
      const input = {
        operation: "generate_exam" as const,
        scope: queued.scope,
        provider: config.generation.provider,
        model: config.generation.model,
        configVersion: queued.configVersion,
        estimatedInputTokens: 2048,
        maxOutputTokens: 3000,
      };
      const started = await reserveUsage(ctx, { ...input, requestId: `${queued.id}:lost-call` }),
        unused = await reserveUsage(ctx, { ...input, requestId: `${queued.id}:never-started` });
      expect(started.reservedCostMicros).toBeGreaterThan(0);
      expect(
        (
          await fixture.service.rpc("ai_start_usage", {
            p_id: started.id,
            p_actor: ctx.actor.userId,
          })
        ).data,
      ).toBe(true);
      await expire(queued.id);
      await fixture.service
        .from("ai_usage_reservations")
        .update({ lease_expires_at: "2000-01-01T00:00:00Z" })
        .eq("id", started.id);
      await reconcileAiJob(fixture.teacher, queued.id);
      const rows = (
        await fixture.service
          .from("ai_usage_reservations")
          .select("id,status,budget_charge_micros")
          .in("id", [started.id, unused.id])
      ).data!;
      expect(rows.find((row) => row.id === started.id)).toMatchObject({
        status: "settled",
        budget_charge_micros: started.reservedCostMicros,
      });
      expect(rows.find((row) => row.id === unused.id)!.status).toBe("released");
      expect(await usage(queued.id)).toEqual([
        {
          input_tokens: null,
          output_tokens: null,
          status: "failed",
          error_code: "WORKER_UNAVAILABLE",
        },
      ]);
      await runAiJob(queued.id);
      expect(await usage(queued.id)).toHaveLength(2);
      expect(await drafts(queued.id)).toHaveLength(1);
      expect(calls).toBe(1);
    });
    it("does not let a cancelled worker start a bound reservation or expose its execution token to an administrator browser", async () => {
      const config = await getAiConfig(fixture.admin),
        queued = await requestAssessmentGeneration(fixture.teacher, request()),
        claimed = await fixture.service.rpc("ai_claim_job", { p_id: queued.id });
      const token = (claimed.data as { token: string }).token,
        ctx = {
          ...fixture.teacher,
          supabase: fixture.service,
          execution: { mode: "worker" as const, jobId: queued.id, token },
        };
      const reserved = await reserveUsage(ctx, {
        requestId: `${queued.id}:before-cancellation`,
        operation: "generate_exam",
        scope: queued.scope,
        provider: config.generation.provider,
        model: config.generation.model,
        configVersion: config.version,
        estimatedInputTokens: 2048,
        maxOutputTokens: 3000,
      });
      await saveAiConfig(fixture.admin, {
        expectedVersion: config.version,
        patch: { permissions: { ...config.permissions, generate_exam: false } },
      });
      expect((await reconcileAiJob(fixture.teacher, queued.id)).status).toBe("cancelled");
      expect(
        (
          await fixture.service.rpc("ai_start_usage", {
            p_id: reserved.id,
            p_actor: ctx.actor.userId,
          })
        ).error,
      ).not.toBeNull();
      expect(calls).toBe(0);
      expect(
        (
          await fixture.service
            .from("ai_usage_reservations")
            .select("status")
            .eq("id", reserved.id)
            .single()
        ).data!.status,
      ).toBe("released");
      expect(
        (
          await fixture.admin.supabase
            .from("ai_usage_reservations")
            .select("execution_token")
            .eq("id", reserved.id)
        ).error,
      ).not.toBeNull();
    });
    it("reuses a committed draft after the final job acknowledgement is lost", async () => {
      const queued = await requestAssessmentGeneration(fixture.teacher, request());
      loseFinish = true;
      await expect(runAiJob(queued.id)).rejects.toMatchObject({ code: "WORKER_UNAVAILABLE" });
      expect(await drafts(queued.id)).toHaveLength(1);
      expect(calls).toBe(1);
      await reconcileAiJob(fixture.teacher, queued.id);
      await runAiJob(queued.id);
      expect((await getAiJob(fixture.teacher, queued.id)).status).toBe("succeeded");
      expect(await drafts(queued.id)).toHaveLength(1);
      expect(calls).toBe(1);
    });
    it("enforces the execution token at the raw RPC boundary before any domain document is processed", async () => {
      const queued = await requestAssessmentGeneration(fixture.teacher, request());
      await fixture.service.rpc("ai_claim_job", { p_id: queued.id });
      const args = {
        p_actor: fixture.teacher.actor.userId,
        p_job: queued.id,
        p_token: randomUUID(),
      };
      expect(
        (
          await fixture.service.rpc("assessment_save_generated", {
            ...args,
            p_base: null!,
            p_expected: null!,
            p_doc: {},
          })
        ).error?.message,
      ).toBe("CONFLICT");
      expect(
        (
          await fixture.service.rpc("assessment_begin_analysis", {
            ...args,
            p_attempt: fixture.attempt.id,
            p_initial: [],
          })
        ).error?.message,
      ).toBe("CONFLICT");
      expect(
        (
          await fixture.service.rpc("assessment_save_analysis_item", {
            ...args,
            p_analysis: randomUUID(),
            p_item: {},
          })
        ).error?.message,
      ).toBe("CONFLICT");
      expect(
        (
          await fixture.service.rpc("assessment_complete_analysis", {
            ...args,
            p_analysis: randomUUID(),
          })
        ).error?.message,
      ).toBe("CONFLICT");
      expect(await drafts(queued.id)).toHaveLength(0);
    });
    it("retains actual usage and denies a teacher result after teaching responsibility is revoked in flight", async () => {
      const assignment = (
        await fixture.service
          .from("academy_teaching_assignments")
          .select("*")
          .eq("course_id", fixture.lesson.courseId)
          .eq("teacher_user_id", fixture.teacher.actor.userId)
          .is("class_id", null)
          .single()
      ).data!;
      const record = {
        id: assignment.id,
        courseId: assignment.course_id,
        classId: null,
        teacherUserId: assignment.teacher_user_id,
        active: true,
        revision: assignment.revision,
      };
      let suspendedRevision = 0;
      const queued = await requestAssessmentGeneration(fixture.teacher, request());
      duringResponse = async () => {
        const saved = await saveCatalogEntity(fixture.admin, {
          entity: "assignment",
          expectedRevision: record.revision,
          record: { ...record, active: false },
        });
        suspendedRevision = "revision" in saved ? saved.revision : 0;
      };
      try {
        await expect(runAiJob(queued.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
        expect(await drafts(queued.id)).toHaveLength(0);
        expect(await usage(queued.id)).toMatchObject([{ input_tokens: 120, output_tokens: 60 }]);
      } finally {
        if (suspendedRevision)
          await saveCatalogEntity(fixture.admin, {
            entity: "assignment",
            expectedRevision: suspendedRevision,
            record,
          });
      }
    });
    it.each(["ready", "missing_file", "invalid_file"] as const)(
      "fences actual extraction writes after takeover in the %s path",
      async (path) => {
        const { createMaterialUpload, requestMaterialExtraction } =
          await import("@/lib/ai/materials.server");
        const bytes = new TextEncoder().encode("Official immutable source text");
        const upload = await createMaterialUpload(fixture.teacher, {
          lessonId: fixture.lesson.id,
          mimeType: "text/plain",
          sizeBytes: bytes.length + (path === "invalid_file" ? 1 : 0),
        });
        if (path !== "missing_file")
          expect(
            (
              await fixture.teacher.supabase.storage
                .from("academy-materials")
                .uploadToSignedUrl(upload.path, upload.token, bytes, { contentType: "text/plain" })
            ).error,
          ).toBeNull();
        const queued = await requestMaterialExtraction(fixture.teacher, upload.material.id);
        const currentFetch = globalThis.fetch;
        let taken = false;
        vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
          const url = new URL(input instanceof Request ? input.url : String(input));
          const response = await currentFetch(input, init);
          const boundary =
            path === "ready" ? "/object/academy-materials/" : "/object/info/academy-materials/";
          if (
            !taken &&
            url.pathname.includes(boundary) &&
            url.pathname.includes(upload.material.id)
          ) {
            taken = true;
            await expire(queued.id);
            expect(
              (await fixture.service.rpc("ai_claim_job", { p_id: queued.id })).error,
            ).toBeNull();
          }
          return response;
        });
        await expect(runAiJob(queued.id)).rejects.toMatchObject({ code: "CONFLICT" });
        expect(taken).toBe(true);
        expect(
          (
            await fixture.service
              .from("academy_materials")
              .select("extraction_status,content_hash,extracted_text,extraction_error")
              .eq("id", upload.material.id)
              .single()
          ).data,
        ).toMatchObject({
          extraction_status: "processing",
          content_hash: null,
          extracted_text: null,
          extraction_error: null,
        });
        expect(
          (
            await fixture.service
              .from("ai_material_sources")
              .select("id")
              .eq("material_id", upload.material.id)
          ).data,
        ).toEqual([]);
      },
    );
    it("fences the extraction worker even though material extraction does not require global AI enablement", async () => {
      const { createMaterialUpload, requestMaterialExtraction } =
        await import("@/lib/ai/materials.server");
      const upload = await createMaterialUpload(fixture.teacher, {
          lessonId: fixture.lesson.id,
          mimeType: "text/plain",
          sizeBytes: 5,
        }),
        queued = await requestMaterialExtraction(fixture.teacher, upload.material.id);
      const claimed = await fixture.service.rpc("ai_claim_job", { p_id: queued.id }),
        token = (claimed.data as { token: string }).token;
      await expire(queued.id);
      await fixture.service.rpc("ai_claim_job", { p_id: queued.id });
      await expect(
        authorizeAiAction(
          {
            ...fixture.teacher,
            supabase: fixture.service,
            execution: { mode: "worker", jobId: queued.id, token },
          },
          "extract_material",
          queued.scope,
        ),
      ).rejects.toMatchObject({ code: "CONFLICT" });
    });
  },
);
