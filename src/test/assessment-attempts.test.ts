import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  startAttempt,
  saveAttemptAnswers,
  finishAttempt,
  getAttempt,
  closeExpiredAttempt,
  closeExpiredAttempts,
} from "@/lib/assessments/attempts.server";
import {
  attemptStartSchema,
  attemptSaveSchema,
  attemptFinishSchema,
  legacyAttemptWriteSchema,
} from "@/lib/assessments/contracts";
import { publishAssessment, saveAssessmentDraft } from "@/lib/assessments/repository.server";
import {
  configureLocalServerEnvironment,
  fixtureIds as ids,
  localFixtureClient,
} from "./fixtures/ai-foundation";
import { draftFixture, audienceFixture } from "./fixtures/ai-assessments";
import { actorFromContext } from "@/lib/ai/policy.server";
import type { AiPolicyContext } from "@/lib/ai/contracts";
import pg from "pg";
const { dispatch } = vi.hoisted(() => ({
  dispatch: vi.fn(async (_id: string) => `deadline-${randomUUID()}`),
}));
vi.mock("@/lib/assessments/deadline-dispatch.server", () => ({
  dispatchAttemptDeadline: dispatch,
}));
describe("attempt input boundary", () => {
  it("rejects browser identity, sequence, score and time", () => {
    const versionId = randomUUID(),
      attemptId = randomUUID();
    expect(attemptStartSchema.safeParse({ versionId, seq: 10 }).success).toBe(false);
    expect(attemptStartSchema.safeParse({ versionId, startedAt: "2099-01-01" }).success).toBe(
      false,
    );
    expect(
      attemptSaveSchema.safeParse({
        attemptId,
        expectedRevision: 1,
        edits: {},
        studentId: ids.studentB,
      }).success,
    ).toBe(false);
    expect(
      attemptFinishSchema.safeParse({ attemptId, expectedRevision: 1, score: 10 }).success,
    ).toBe(false);
    expect(
      legacyAttemptWriteSchema.safeParse({
        assessmentId: "legacy",
        seq: 0,
        responses: {},
        finish: false,
      }).success,
    ).toBe(false);
    expect(
      legacyAttemptWriteSchema.safeParse({
        assessmentId: "legacy",
        seq: 0,
        responses: {},
        finish: true,
        startedAt: 0,
        score: 10,
        studentKey: ids.studentB,
      }).success,
    ).toBe(false);
  });
});
describe.skipIf(!process.env["VYRON_TEST_DATABASE_URL"])("atomic assessment attempts", () => {
  let student: AiPolicyContext, other: AiPolicyContext, teacher: AiPolicyContext;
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
    [student, other, teacher] = await Promise.all([
      ctx(ids.studentA),
      ctx(ids.studentB),
      ctx(ids.teacher),
    ]);
  });
  async function published(
    options: {
      dueAt?: string;
      releaseRule?: "scheduled" | "lesson_completed";
      attempts?: number;
    } = {},
  ) {
    const draft = draftFixture();
    draft.rules.attempts = options.attempts ?? 2;
    draft.questions.push({ ...draft.questions[0]!, id: randomUUID(), q: "Segunda questão" });
    const saved = await saveAssessmentDraft(teacher, draft);
    return publishAssessment(teacher, {
      draftId: saved.id,
      expectedRevision: saved.revision,
      audience: {
        ...audienceFixture(),
        dueAt: options.dueAt ?? null,
        releaseRule: options.releaseRule ?? "scheduled",
      },
    });
  }
  it("creates one active attempt and one deadline dispatch under two concurrent tabs", async () => {
    const version = await published();
    dispatch.mockClear();
    const attempts = await Promise.all(
      Array.from({ length: 8 }, () => startAttempt(student, version.id)),
    );
    expect(new Set(attempts.map((a) => a.id)).size).toBe(1);
    expect(attempts.every((a) => a.seq === 1)).toBe(true);
    expect(dispatch).toHaveBeenCalledTimes(1);
    const first = attempts[0]!;
    expect(Date.parse(first.deadlineAt) - Date.parse(first.startedAt)).toBe(30 * 60000);
    expect(first.releasedResult).toBeNull();
    await expect(startAttempt(other, version.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
  it("rejects an old autosave revision and persists only the confirmed winning edit", async () => {
    const version = await published(),
      active = await startAttempt(student, version.id),
      question = version.questions[0]!;
    const results = await Promise.allSettled(
      ["Official source A", "Outra fonte"].map((value) =>
        saveAttemptAnswers(student, {
          attemptId: active.id,
          expectedRevision: active.revision,
          edits: { [question.id]: value },
        }),
      ),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const winner = results.find((r) => r.status === "fulfilled")!;
    if (winner.status !== "fulfilled") throw Error("No winning edit");
    expect(winner.value.revision).toBe(active.revision + 1);
    expect(winner.value.answered).toBe(1);
    expect((await getAttempt(student, active.id)).responses).toEqual(winner.value.responses);
    await expect(
      saveAttemptAnswers(student, {
        attemptId: active.id,
        expectedRevision: active.revision,
        edits: { [question.id]: "" },
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(getAttempt(other, active.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(
      (await other.supabase.from("assessment_attempts").select("*").eq("id", active.id)).data,
    ).toEqual([]);
  });
  it("finishes once, counts blanks and assigns subsequent sequences on the server", async () => {
    const version = await published(),
      first = await startAttempt(student, version.id);
    const saved = await saveAttemptAnswers(student, {
      attemptId: first.id,
      expectedRevision: first.revision,
      edits: { [version.questions[0]!.id]: "Official source A" },
    });
    const finished = await Promise.all(
      [1, 2, 3].map(() =>
        finishAttempt(student, { attemptId: saved.id, expectedRevision: saved.revision }),
      ),
    );
    expect(new Set(finished.map((a) => a.finishedAt)).size).toBe(1);
    expect(
      finished.every((a) => a.status === "submitted" && a.answered === 1 && a.unanswered === 1),
    ).toBe(true);
    expect(new Set(finished.map((a) => a.revision)).size).toBe(1);
    const second = await startAttempt(student, version.id);
    expect(second.seq).toBe(2);
    expect(second.id).not.toBe(first.id);
    await finishAttempt(student, { attemptId: second.id, expectedRevision: second.revision });
    await expect(startAttempt(student, version.id)).rejects.toMatchObject({
      code: "LIMIT_REACHED",
    });
  });
  it("closes at the database deadline without a connected browser and ignores late answers", async () => {
    const version = await published(),
      active = await startAttempt(student, version.id);
    const service = await localFixtureClient(ids.admin, "service_role"),
      deadline = new Date(Date.now() - 2000).toISOString();
    expect(
      (
        await service
          .from("assessment_attempts")
          .update({ started_at: new Date(Date.now() - 60000).toISOString(), deadline_at: deadline })
          .eq("id", active.id)
      ).error,
    ).toBeNull();
    await closeExpiredAttempt(active.id);
    await closeExpiredAttempt(active.id);
    const expired = await getAttempt(student, active.id);
    expect(expired.status).toBe("submitted");
    expect(Date.parse(expired.finishedAt!)).toBe(Date.parse(deadline));
    expect(expired.unanswered).toBe(2);
    await expect(
      saveAttemptAnswers(student, {
        attemptId: active.id,
        expectedRevision: active.revision,
        edits: { [version.questions[0]!.id]: "Official source A" },
      }),
    ).rejects.toMatchObject({ code: "ATTEMPT_EXPIRED" });
    expect((await getAttempt(student, active.id)).responses).toEqual({});
  });
  it("uses the delivery window and still expires with AI off and a failed workflow dispatch", async () => {
    const deadline = new Date(Date.now() + 20000).toISOString(),
      version = await published({ dueAt: deadline });
    dispatch.mockRejectedValueOnce(new Error("secret-sentinel"));
    const active = await startAttempt(student, version.id);
    expect(Date.parse(active.deadlineAt)).toBe(Date.parse(deadline));
    const service = await localFixtureClient(ids.admin, "service_role");
    expect(
      (
        await service
          .from("assessment_attempts")
          .update({
            started_at: new Date(Date.now() - 60000).toISOString(),
            deadline_at: new Date(Date.now() - 1000).toISOString(),
          })
          .eq("id", active.id)
      ).error,
    ).toBeNull();
    await closeExpiredAttempts();
    const closed = await getAttempt(student, active.id);
    expect(closed.status).toBe("submitted");
    expect(Date.parse(closed.finishedAt!)).toBeLessThanOrEqual(Date.parse(closed.deadlineAt));
  });
  it("checks lesson prerequisites and rejects unknown response identifiers/options", async () => {
    const service = await localFixtureClient(ids.admin, "service_role");
    expect(
      (
        await service
          .from("academy_lesson_progress")
          .delete()
          .eq("user_id", ids.studentA)
          .eq("lesson_id", ids.lessonA)
      ).error,
    ).toBeNull();
    const version = await published({ releaseRule: "lesson_completed" });
    await expect(startAttempt(student, version.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    const { completeLesson } = await import("@/lib/academy/catalog.server");
    await completeLesson(student, ids.lessonA, 1);
    const active = await startAttempt(student, version.id);
    await expect(
      saveAttemptAnswers(student, {
        attemptId: active.id,
        expectedRevision: active.revision,
        edits: { unknown: "A" },
      }),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });
    await expect(
      saveAttemptAnswers(student, {
        attemptId: active.id,
        expectedRevision: active.revision,
        edits: { [version.questions[0]!.id]: "Opção inventada" },
      }),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });
  });
  it("denies an in-progress attempt after enrollment suspension", async () => {
    const version = await published(),
      active = await startAttempt(student, version.id);
    const service = await localFixtureClient(ids.admin, "service_role");
    const enrollment = await service
      .from("academy_course_enrollments")
      .select("id,status")
      .eq("student_user_id", ids.studentA)
      .eq("course_id", ids.courseA)
      .single();
    expect(enrollment.error).toBeNull();
    try {
      expect(
        (
          await service
            .from("academy_course_enrollments")
            .update({ status: "suspended" })
            .eq("id", enrollment.data!.id)
        ).error,
      ).toBeNull();
      await expect(getAttempt(student, active.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(
        saveAttemptAnswers(student, {
          attemptId: active.id,
          expectedRevision: active.revision,
          edits: { [version.questions[0]!.id]: "Official source A" },
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    } finally {
      expect(
        (
          await service
            .from("academy_course_enrollments")
            .update({ status: enrollment.data!.status })
            .eq("id", enrollment.data!.id)
        ).error,
      ).toBeNull();
    }
  });
  it.each(["save", "finish", "read"] as const)(
    "rechecks enrollment after waiting for the attempt row lock (%s)",
    async (operation) => {
      const version = await published(),
        active = await startAttempt(student, version.id);
      const service = await localFixtureClient(ids.admin, "service_role");
      const connectionString = process.env["VYRON_TEST_DATABASE_URL"]!;
      if (new URL(connectionString).hostname !== "127.0.0.1")
        throw Error("Loopback database required");
      const locker = new pg.Client({ connectionString });
      await locker.connect();
      const enrollment = await service
        .from("academy_course_enrollments")
        .select("id,status")
        .eq("student_user_id", ids.studentA)
        .eq("course_id", ids.courseA)
        .single();
      try {
        await locker.query("begin");
        await locker.query("select id from public.assessment_attempts where id=$1 for update", [
          active.id,
        ]);
        const action =
          operation === "save"
            ? saveAttemptAnswers(student, {
                attemptId: active.id,
                expectedRevision: active.revision,
                edits: { [version.questions[0]!.id]: "Official source A" },
              })
            : operation === "finish"
              ? finishAttempt(student, { attemptId: active.id, expectedRevision: active.revision })
              : getAttempt(student, active.id);
        const pending = action.then(
          () => null,
          (error) => error,
        );
        let waiting = false;
        for (let n = 0; n < 100; n++) {
          await locker.query("select pg_stat_clear_snapshot()");
          const functionName =
            operation === "save"
              ? "assessment_save_answers"
              : operation === "finish"
                ? "assessment_finish_attempt"
                : "assessment_get_attempt";
          waiting = (
            await locker.query(
              "select exists(select 1 from pg_stat_activity where pid<>pg_backend_pid() and wait_event_type='Lock' and query like $1) waiting",
              [`%${functionName}%`],
            )
          ).rows[0].waiting;
          if (waiting) break;
          await new Promise((resolve) => setTimeout(resolve, 10));
        }
        expect(waiting).toBe(true);
        expect(
          (
            await service
              .from("academy_course_enrollments")
              .update({ status: "suspended" })
              .eq("id", enrollment.data!.id)
          ).error,
        ).toBeNull();
        await locker.query("commit");
        expect(await pending).toMatchObject({ code: "FORBIDDEN" });
      } finally {
        await locker.query("rollback");
        await locker.end();
        expect(
          (
            await service
              .from("academy_course_enrollments")
              .update({ status: enrollment.data!.status })
              .eq("id", enrollment.data!.id)
          ).error,
        ).toBeNull();
      }
    },
  );
});
