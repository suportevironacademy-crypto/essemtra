import { randomUUID } from "node:crypto";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { publishLesson, endLiveLesson } from "@/lib/academy/events.server";
import { dispatchAiEvent } from "@/lib/ai/automation.server";
import { getAiJob, runAiJob } from "@/lib/ai/jobs.server";
import { saveCatalogEntity } from "@/lib/academy/catalog.server";
import { lessonSchema } from "@/lib/academy/contracts";
import { getAiConfig, saveAiConfig } from "@/lib/ai/config.server";
import {
  getTeacherAssessment,
  saveAssessmentDraft,
  publishAssessment,
  getStudentAssessment,
} from "@/lib/assessments/repository.server";
import { getGenerationSources, lessonTextSource } from "@/lib/ai/education.server";
import { startAttempt, saveAttemptAnswers, finishAttempt } from "@/lib/assessments/attempts.server";
import { actorFromContext } from "@/lib/ai/policy.server";
import { supportFixture, configureSupportAi } from "./fixtures/ai-support-context";
import { draftFixture, audienceFixture } from "./fixtures/ai-assessments";
import { fixtureIds, localFixtureClient } from "./fixtures/ai-foundation";
vi.mock("@/lib/assessments/deadline-dispatch.server", () => ({
  dispatchAttemptDeadline: async () => `fixture-${randomUUID()}`,
}));
vi.mock("@/lib/ai/dispatch.server", () => ({
  dispatchAiWorkflow: async () => `fixture-job-${randomUUID()}`,
  aiWorkflowState: async () => "failed",
}));
vi.mock("@/lib/ai/event-dispatch.server", () => ({
  dispatchAiEventWorkflow: async () => `fixture-event-${randomUUID()}`,
}));
describe.skipIf(!process.env["VYRON_TEST_DATABASE_URL"])("transactional academy automation", () => {
  let fixture: Awaited<ReturnType<typeof supportFixture>>, sourceIds: string[], calls: number;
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
        automations: { onLessonPublished: true, onLiveEnded: true, onAttemptSubmitted: true },
      },
    });
    calls = 0;
    sourceIds = [];
    const network = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (url.hostname !== "api.openai.com") return network(input, init);
      calls++;
      const question = draftFixture().questions[0]!;
      return Response.json({
        id: "resp_automation",
        created_at: 1000,
        model: "fixture-support-generation",
        output: [
          {
            type: "message",
            id: "msg_automation",
            role: "assistant",
            content: [
              {
                type: "output_text",
                text: JSON.stringify({
                  questions: Array.from({ length: 5 }, (_, index) => ({
                    ...question,
                    id: `generated-${index}`,
                    points: 1,
                    sourceIds,
                  })),
                }),
                annotations: [],
              },
            ],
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
  async function lesson(
    kind: "recorded" | "live" = "recorded",
    body = "Fluxo de caixa: registre entradas e saídas.",
  ) {
    return lessonSchema.parse(
      await saveCatalogEntity(fixture.teacher, {
        entity: "lesson",
        expectedRevision: 0,
        record: {
          ...fixture.lesson,
          id: randomUUID(),
          kind,
          body,
          status: "draft",
          version: 1,
          endedAt: null,
        },
      }),
    );
  }
  async function event(entityId: string, type: string) {
    const result = await fixture.service
      .from("ai_domain_events")
      .select("*")
      .eq("entity_id", entityId)
      .eq("type", type)
      .order("entity_version", { ascending: false })
      .limit(1);
    expect(result.error).toBeNull();
    return result.data![0]!;
  }
  it("records publication atomically and generates one unpublished draft across repeated deliveries", async () => {
    const draftLesson = await lesson(),
      published = await publishLesson(fixture.teacher, {
        lessonId: draftLesson.id,
        expectedVersion: draftLesson.version,
      });
    expect(published.status).toBe("published");
    const created = await event(published.id, "lesson_published");
    expect(created.actor_id).toBe(fixture.teacher.actor.userId);
    sourceIds = (
      await getGenerationSources(fixture.teacher, {
        courseId: published.courseId,
        lessonIds: [published.id],
      })
    ).map((source) => source.id);
    const first = await dispatchAiEvent(created.id),
      repeated = await dispatchAiEvent(created.id);
    expect(first.jobId).not.toBeNull();
    expect(repeated.jobId).toBe(first.jobId);
    await runAiJob(first.jobId!);
    await runAiJob(first.jobId!);
    expect(calls).toBe(1);
    const job = await getAiJob(fixture.teacher, first.jobId!),
      saved = await getTeacherAssessment(
        fixture.teacher,
        job.resultRef!.replace("assessment:", ""),
      );
    expect(saved.state).toBe("draft");
    expect(saved.kind).toBe("exam");
    expect(saved.lessonIds).toEqual([published.id]);
    const notifications = await fixture.service
      .from("ai_notifications")
      .select("url,type")
      .eq("job_id", job.id);
    expect(notifications.error).toBeNull();
    expect(notifications.data).toEqual([
      { url: `/professor/avaliacoes?draftId=${saved.id}`, type: "succeeded" },
    ]);
    expect(
      (
        await fixture.service
          .from("assessment_drafts")
          .select("id")
          .contains("doc", { origin: { jobId: first.jobId } })
      ).data,
    ).toHaveLength(1);
    expect(
      (
        await fixture.service
          .from("assessment_student_versions")
          .select("id")
          .eq("draft_id", saved.id)
      ).data,
    ).toEqual([]);
    const afterReload = await publishLesson(fixture.teacher, {
      lessonId: published.id,
      expectedVersion: published.version,
    });
    expect(afterReload.version).toBe(published.version);
    expect((await event(published.id, "lesson_published")).id).toBe(created.id);
  }, 15000);
  it("does not retroactively run a publication captured with automation disabled", async () => {
    const config = await getAiConfig(fixture.admin);
    const off = await saveAiConfig(fixture.admin, {
      expectedVersion: config.version,
      patch: { automations: { ...config.automations, onLessonPublished: false } },
    });
    const created = await lesson(),
      published = await publishLesson(fixture.teacher, {
        lessonId: created.id,
        expectedVersion: created.version,
      }),
      stored = await event(published.id, "lesson_published");
    expect(stored.status).toBe("skipped");
    await saveAiConfig(fixture.admin, {
      expectedVersion: off.version,
      patch: { automations: { ...off.automations, onLessonPublished: true } },
    });
    expect(await dispatchAiEvent(stored.id)).toEqual({ jobId: null });
    expect(calls).toBe(0);
  });
  it("exposes missing official content without a fabricated draft or a model call", async () => {
    const created = await lesson("recorded", ""),
      published = await publishLesson(fixture.teacher, {
        lessonId: created.id,
        expectedVersion: created.version,
      }),
      stored = await event(published.id, "lesson_published");
    expect(await dispatchAiEvent(stored.id)).toEqual({ jobId: null });
    expect((await event(published.id, "lesson_published")).status).toBe("needs_content");
    expect(calls).toBe(0);
  });
  it("denies an unassigned teacher and prevents a raw authorized catalog RPC from bypassing the outbox", async () => {
    const created = await lesson(),
      supabase = await localFixtureClient(fixtureIds.unassignedTeacher),
      unauthorized = {
        ...fixture.teacher,
        supabase,
        actor: await actorFromContext({ userId: fixtureIds.unassignedTeacher, supabase }),
      };
    await expect(
      publishLesson(unauthorized, { lessonId: created.id, expectedVersion: created.version }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    const record = {
      id: created.id,
      course_id: created.courseId,
      module_id: created.moduleId,
      class_id: created.classId,
      teacher_user_id: created.teacherUserId,
      kind: created.kind,
      title: created.title,
      body: created.body,
      transcript: "",
      video_url: null,
      version: 1,
      status: "published",
      starts_at: created.startsAt,
      ended_at: null,
      room_id: null,
      position: 0,
    };
    expect(
      (
        await fixture.teacher.supabase.rpc("academy_save_catalog", {
          p_actor: fixture.teacher.actor.userId,
          p_entity: "lesson",
          p_expected: created.version,
          p_record: record,
        })
      ).error,
    ).toBeNull();
    expect((await event(created.id, "lesson_published")).entity_version).toBe(2);
    expect(
      (
        await fixture.student.supabase.rpc("academy_save_catalog", {
          p_actor: fixture.teacher.actor.userId,
          p_entity: "lesson",
          p_expected: 2,
          p_record: record,
        })
      ).error,
    ).not.toBeNull();
  });
  it("ends a live lesson with server time and scopes its draft and human publication to its real class", async () => {
    const created = await lesson("live"),
      published = await publishLesson(fixture.teacher, {
        lessonId: created.id,
        expectedVersion: created.version,
      });
    expect(
      (await fixture.service.from("ai_domain_events").select("id").eq("entity_id", published.id))
        .data,
    ).toEqual([]);
    const ended = await endLiveLesson(fixture.teacher, {
      lessonId: published.id,
      expectedVersion: published.version,
    });
    expect(Math.abs(Date.now() - Date.parse(ended.endedAt!))).toBeLessThan(5000);
    expect(
      (await endLiveLesson(fixture.teacher, { lessonId: ended.id, expectedVersion: ended.version }))
        .endedAt,
    ).toBe(ended.endedAt);
    const stored = await event(ended.id, "live_lesson_ended");
    sourceIds = (
      await getGenerationSources(fixture.teacher, {
        courseId: ended.courseId,
        lessonIds: [ended.id],
      })
    ).map((source) => source.id);
    const dispatched = await dispatchAiEvent(stored.id);
    await runAiJob(dispatched.jobId!);
    const job = await getAiJob(fixture.teacher, dispatched.jobId!),
      draft = await getTeacherAssessment(
        fixture.teacher,
        job.resultRef!.replace("assessment:", ""),
      );
    expect(draft.kind).toBe("exercise");
    expect(draft.classId).toBe(ended.classId);
    expect(draft.state).toBe("draft");
    const version = await publishAssessment(fixture.teacher, {
      draftId: draft.id,
      expectedRevision: draft.revision,
      audience: {
        kind: "class",
        classId: ended.classId,
        studentIds: [],
        availableAt: new Date().toISOString(),
        dueAt: null,
        releaseRule: "live_ended",
      },
    });
    expect((await getStudentAssessment(fixture.student, version.id)).versionId).toBe(version.id);
    const supabase = await localFixtureClient(fixtureIds.studentA),
      other = {
        ...fixture.student,
        supabase,
        actor: await actorFromContext({ userId: fixtureIds.studentA, supabase }),
      };
    await expect(getStudentAssessment(other, version.id)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  }, 15000);
  async function submit(essay: boolean) {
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
    draft.questions[0]!.sourceIds = [source.id];
    if (essay)
      Object.assign(draft.questions[0]!, {
        kind: "essay",
        options: [],
        answerKey: {
          ...draft.questions[0]!.answerKey,
          correctAnswer: null,
          rubric: "Explique entradas e saídas com base na fonte.",
        },
      });
    const saved = await saveAssessmentDraft(fixture.teacher, draft),
      version = await publishAssessment(fixture.teacher, {
        draftId: saved.id,
        expectedRevision: saved.revision,
        audience: { ...audienceFixture(), studentIds: [fixture.student.actor.userId] },
      });
    let attempt = await startAttempt(fixture.student, version.id);
    if (essay)
      attempt = await saveAttemptAnswers(fixture.student, {
        attemptId: attempt.id,
        expectedRevision: attempt.revision,
        edits: { [draft.questions[0]!.id]: "Entradas e saídas formam o saldo." },
      });
    return finishAttempt(fixture.student, {
      attemptId: attempt.id,
      expectedRevision: attempt.revision,
    });
  }
  it("records submission once and skips objective-only AI analysis without releasing a grade", async () => {
    const attempt = await submit(false),
      stored = await event(attempt.id, "attempt_submitted");
    expect(stored.actor_id).toBe(fixture.student.actor.userId);
    expect(await dispatchAiEvent(stored.id)).toEqual({ jobId: null });
    expect(calls).toBe(0);
    expect(attempt.releasedResult).toBeNull();
    await finishAttempt(fixture.student, {
      attemptId: attempt.id,
      expectedRevision: attempt.revision,
    });
    expect((await event(attempt.id, "attempt_submitted")).id).toBe(stored.id);
  });
  it("derives the analysis actor from the responsible publisher for a nonblank essay submission", async () => {
    const attempt = await submit(true),
      stored = await event(attempt.id, "attempt_submitted"),
      dispatched = await dispatchAiEvent(stored.id);
    const job = await getAiJob(fixture.teacher, dispatched.jobId!);
    expect(job.actorId).toBe(fixture.teacher.actor.userId);
    expect(job.operation).toBe("analyze_attempt");
    expect(attempt.releasedResult).toBeNull();
    expect(calls).toBe(0);
  });
  it("replaces a client end timestamp with server time and prevents reopening the ended lesson", async () => {
    const created = await lesson("live"),
      ended = lessonSchema.parse(
        await saveCatalogEntity(fixture.teacher, {
          entity: "lesson",
          expectedRevision: created.version,
          record: { ...created, status: "published", endedAt: "2000-01-01T00:00:00Z" },
        }),
      );
    expect(Math.abs(Date.now() - Date.parse(ended.endedAt!))).toBeLessThan(5000);
    await expect(
      saveCatalogEntity(fixture.teacher, {
        entity: "lesson",
        expectedRevision: ended.version,
        record: { ...ended, endedAt: null },
      }),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });
    expect((await event(ended.id, "live_lesson_ended")).entity_version).toBe(ended.version);
  });
});
