import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  listStudentAssessments,
  saveAssessmentDraft,
  publishAssessment,
} from "@/lib/assessments/repository.server";
import { startAttempt, finishAttempt } from "@/lib/assessments/attempts.server";
import { releaseGrade } from "@/lib/assessments/grading.server";
import {
  configureLocalServerEnvironment,
  fixtureIds as ids,
  localFixtureClient,
} from "./fixtures/ai-foundation";
import { draftFixture, audienceFixture } from "./fixtures/ai-assessments";
import { actorFromContext } from "@/lib/ai/policy.server";
import type { AiPolicyContext } from "@/lib/ai/contracts";
vi.mock("@/lib/assessments/deadline-dispatch.server", () => ({
  dispatchAttemptDeadline: async () => `fixture-${randomUUID()}`,
}));
describe.skipIf(!process.env["VYRON_TEST_DATABASE_URL"])("own student assessment library", () => {
  let teacher: AiPolicyContext, student: AiPolicyContext, other: AiPolicyContext;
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
    [teacher, student, other] = await Promise.all([
      ctx(ids.teacher),
      ctx(ids.studentA),
      ctx(ids.studentB),
    ]);
  });
  it("lists scheduled metadata without questions, then only own confirmed attempts and released scores", async () => {
    const saved = await saveAssessmentDraft(teacher, draftFixture());
    const version = await publishAssessment(teacher, {
      draftId: saved.id,
      expectedRevision: saved.revision,
      audience: audienceFixture(),
    });
    const read = () => listStudentAssessments(student, { versionId: version.id, limit: 1 });
    let page = await read();
    expect(page.activities[0]).toMatchObject({
      id: version.id,
      available: true,
      attemptCount: 0,
      attempts: [],
    });
    expect(JSON.stringify(page)).not.toMatch(/answerKey|correctAnswer|Official source A/);
    let attempt = await startAttempt(student, version.id);
    attempt = await finishAttempt(student, {
      attemptId: attempt.id,
      expectedRevision: attempt.revision,
    });
    page = await read();
    expect(page.activities[0]?.attempts[0]).toMatchObject({ id: attempt.id, releasedScore: null });
    expect(page.progress.releasedCount).toBe(0);
    await releaseGrade(teacher, {
      attemptId: attempt.id,
      proposalId: null,
      expectedRevision: attempt.revision,
      awardedPoints: { [saved.questions[0]!.id]: 0 },
      feedback: "Conferido pelo professor",
    });
    page = await read();
    expect(page.activities[0]?.attempts[0]).toMatchObject({ releasedScore: 0 });
    expect(page.progress).toMatchObject({ releasedCount: 1, averageNormalized: 0 });
    expect(
      (await listStudentAssessments(other, { versionId: version.id, limit: 1 })).activities,
    ).toEqual([]);
  });
  it("shows scheduled and prerequisite-locked metadata without releasing the questions", async () => {
    const draft = await saveAssessmentDraft(teacher, draftFixture());
    const version = await publishAssessment(teacher, {
      draftId: draft.id,
      expectedRevision: draft.revision,
      audience: {
        ...audienceFixture(),
        availableAt: new Date(Date.now() + 86400000).toISOString(),
      },
    });
    const page = await listStudentAssessments(student, { versionId: version.id, limit: 1 });
    expect(page.activities[0]?.available).toBe(false);
    expect(page.activities[0]?.attemptCount).toBe(0);
    expect(
      (await listStudentAssessments(student, { lessonId: ids.lessonB, limit: 1 })).activities,
    ).toEqual([]);
    await expect(listStudentAssessments(student, { limit: 101 })).rejects.toMatchObject({
      code: "INVALID_INPUT",
    });
  });
});
