import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  listTeacherAssessments,
  getTeacherPublication,
  getTeacherAssessmentAttempts,
  saveAssessmentDraft,
  publishAssessment,
} from "@/lib/assessments/repository.server";
import { startAttempt, finishAttempt } from "@/lib/assessments/attempts.server";
import {
  configureLocalServerEnvironment,
  fixtureIds as ids,
  localFixtureClient,
} from "./fixtures/ai-foundation";
import { draftFixture, audienceFixture } from "./fixtures/ai-assessments";
import { actorFromContext } from "@/lib/ai/policy.server";
import type { AiPolicyContext } from "@/lib/ai/contracts";
vi.mock("@/lib/assessments/deadline-dispatch.server", () => ({
  dispatchAttemptDeadline: async () => `fixture-deadline-${randomUUID()}`,
}));
describe.skipIf(!process.env["VYRON_TEST_DATABASE_URL"])(
  "scoped teacher assessment library",
  () => {
    let teacher: AiPolicyContext,
      student: AiPolicyContext,
      other: AiPolicyContext,
      admin: AiPolicyContext;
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
      [teacher, student, other, admin] = await Promise.all([
        ctx(ids.teacher),
        ctx(ids.studentA),
        ctx(ids.unassignedTeacher),
        ctx(ids.admin),
      ]);
    });
    it("lists persisted summaries and pending jobs without returning answer keys or private payloads", async () => {
      const saved = await saveAssessmentDraft(teacher, draftFixture()),
        service = await localFixtureClient(ids.admin, "service_role");
      const { getAiConfig } = await import("@/lib/ai/config.server"),
        config = await getAiConfig(admin);
      const request = {
        scope: { courseId: ids.courseA, lessonIds: [ids.lessonA] },
        action: "generate",
        draftId: null,
        expectedDraftRevision: null,
        questionId: null,
        title: "Tarefa persistida da biblioteca",
        kind: "exam",
        count: 1,
        difficulty: "easy",
        rules: saved.rules,
        distribution: [
          { kind: "multiple_choice", count: 1, points: 3, lessonId: ids.lessonA, topic: "Fontes" },
        ],
        idempotencyKey: randomUUID(),
      };
      const enqueued = await service.rpc("ai_enqueue_job", {
        p_actor: ids.teacher,
        p_config: config.version,
        p_request: {
          operation: "generate_exam",
          scope: request.scope,
          payload: { request, baseDraft: null },
          idempotencyKey: request.idempotencyKey,
        },
      });
      expect(enqueued.error).toBeNull();
      const library = await listTeacherAssessments(teacher, { limit: 100 });
      let page = library,
        found = page.drafts.some((d) => d.id === saved.id),
        pages = 1;
      while (!found && page.nextCursor && pages++ < 100) {
        const previous = page.nextCursor;
        page = await listTeacherAssessments(teacher, { limit: 100, cursor: previous });
        expect(page.nextCursor).not.toBe(previous);
        found = page.drafts.some((d) => d.id === saved.id);
      }
      expect(found).toBe(true);
      expect(
        library.jobs.some(
          (item) => item.job.status === "queued" && item.job.operation === "generate_exam",
        ),
      ).toBe(true);
      expect(JSON.stringify(library)).not.toContain("answerKey");
      expect(JSON.stringify(library)).not.toContain("baseDraft");
      expect(
        (await listTeacherAssessments(other, { limit: 100 })).drafts.some((d) => d.id === saved.id),
      ).toBe(false);
      await expect(listTeacherAssessments(student, { limit: 20 })).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
    });
    it("paginates the library without overlap and filters by official lesson", async () => {
      await saveAssessmentDraft(teacher, draftFixture());
      await saveAssessmentDraft(teacher, draftFixture());
      const first = await listTeacherAssessments(teacher, {
        limit: 1,
        courseId: ids.courseA,
        lessonId: ids.lessonA,
      });
      expect(first.drafts).toHaveLength(1);
      expect(first.nextCursor).toBeTruthy();
      const next = await listTeacherAssessments(teacher, {
        limit: 1,
        cursor: first.nextCursor!,
        courseId: ids.courseA,
        lessonId: ids.lessonA,
      });
      expect(next.drafts[0]?.id).not.toBe(first.drafts[0]?.id);
      expect(
        (await listTeacherAssessments(teacher, { limit: 20, lessonId: ids.lessonB })).drafts,
      ).toEqual([]);
    });
    it("lists only authorized attempts with actual student names and release status", async () => {
      const saved = await saveAssessmentDraft(teacher, draftFixture()),
        version = await publishAssessment(teacher, {
          draftId: saved.id,
          expectedRevision: saved.revision,
          audience: audienceFixture(),
        });
      const active = await startAttempt(student, version.id);
      await finishAttempt(student, { attemptId: active.id, expectedRevision: active.revision });
      const page = await getTeacherAssessmentAttempts(teacher, {
        versionId: version.id,
        limit: 20,
      });
      expect((await getTeacherPublication(teacher, saved.id))?.id).toBe(version.id);
      expect(page.attempts[0]).toMatchObject({
        id: active.id,
        studentUserId: ids.studentA,
        studentName: "Aluno A",
        status: "submitted",
        released: false,
      });
      await expect(
        getTeacherAssessmentAttempts(other, { versionId: version.id, limit: 20 }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(
        getTeacherAssessmentAttempts(student, { versionId: version.id, limit: 20 }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    });
  },
);
