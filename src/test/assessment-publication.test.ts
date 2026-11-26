import { beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { assessmentDraftSchema } from "@/lib/assessments/contracts";
import {
  saveAssessmentDraft,
  publishAssessment,
  getTeacherAssessment,
  getStudentAssessment,
} from "@/lib/assessments/repository.server";
import { draftFixture, audienceFixture } from "./fixtures/ai-assessments";
import {
  configureLocalServerEnvironment,
  fixtureIds as ids,
  localFixtureClient,
} from "./fixtures/ai-foundation";
import { actorFromContext } from "@/lib/ai/policy.server";
import type { AiPolicyContext } from "@/lib/ai/contracts";

async function context(userId: string): Promise<AiPolicyContext> {
  const supabase = await localFixtureClient(userId);
  return {
    actor: await actorFromContext({ userId, supabase }),
    supabase,
    execution: { mode: "session" },
  };
}
describe("assessment draft validation", () => {
  it("rejects missing sources, duplicate options, nonpositive points and more than 60 questions", () => {
    const draft = draftFixture(),
      question = draft.questions[0]!;
    expect(assessmentDraftSchema.safeParse(draft).success).toBe(true);
    expect(
      assessmentDraftSchema.safeParse({ ...draft, questions: Array(61).fill(question) }).success,
    ).toBe(false);
    for (const patch of [
      { points: 0 },
      { options: ["A", " A "] },
      { sourceIds: [] },
      { sourceIds: ["invented"] },
      { answerKey: { ...question.answerKey, correctAnswer: "missing" } },
    ])
      expect(
        assessmentDraftSchema.safeParse({ ...draft, questions: [{ ...question, ...patch }] })
          .success,
      ).toBe(false);
  });
  it("requires explicit answer contracts for all four types and preserves accents", async () => {
    const { normalizeShortAnswer } = await import("@/lib/assessments/model");
    expect(normalizeShortAnswer("  AC\u0327A\u0303O \n prática ", false)).toBe("ação prática");
    expect(normalizeShortAnswer("ação", false)).not.toBe(normalizeShortAnswer("acao", false));
    const draft = draftFixture(),
      q = draft.questions[0]!;
    expect(
      assessmentDraftSchema.safeParse({
        ...draft,
        questions: [
          {
            ...q,
            kind: "true_false",
            options: ["Verdadeiro", "Falso"],
            answerKey: { ...q.answerKey, correctAnswer: "Verdadeiro" },
          },
          {
            ...q,
            id: randomUUID(),
            kind: "short_answer",
            options: [],
            answerKey: { ...q.answerKey, correctAnswer: null, acceptedAnswers: ["Ação"] },
          },
          {
            ...q,
            id: randomUUID(),
            kind: "essay",
            options: [],
            answerKey: {
              ...q.answerKey,
              correctAnswer: null,
              rubric: "Explicar a relação com a fonte.",
            },
          },
        ],
      }).success,
    ).toBe(true);
  });
});
describe.skipIf(!process.env["VYRON_TEST_DATABASE_URL"])(
  "assessment publication transaction",
  () => {
    let teacher: AiPolicyContext, student: AiPolicyContext;
    beforeAll(async () => {
      await configureLocalServerEnvironment();
      teacher = await context(ids.teacher);
      student = await context(ids.studentA);
    });
    it("persists a private draft and accepts exactly one concurrent publication", async () => {
      const saved = await saveAssessmentDraft(teacher, draftFixture());
      expect(
        (await getTeacherAssessment(teacher, saved.id)).questions[0]?.answerKey.correctAnswer,
      ).toBe("Official source A");
      const outcomes = await Promise.allSettled(
        [1, 2].map(() =>
          publishAssessment(teacher, {
            draftId: saved.id,
            expectedRevision: saved.revision,
            audience: audienceFixture(),
          }),
        ),
      );
      expect(outcomes.filter((result) => result.status === "fulfilled")).toHaveLength(1);
      const successful = outcomes.find((result) => result.status === "fulfilled")!;
      if (successful.status !== "fulfilled") throw Error("Expected one publication");
      const visible = await getStudentAssessment(student, successful.value.id);
      expect(visible.questions[0]?.q).toBe(saved.questions[0]?.q);
      expect(JSON.stringify(visible)).not.toContain("answerKey");
      expect(JSON.stringify(visible)).not.toContain("A fonte registrada");
      expect(JSON.stringify(visible)).not.toContain("sourceIds");
      const raw = await student.supabase
        .from("assessment_student_versions")
        .select("public_doc")
        .eq("id", successful.value.id)
        .single();
      expect(raw.error).toBeNull();
      expect(JSON.stringify(raw.data)).not.toContain("answerKey");
      const keys = await student.supabase
        .from("assessment_answer_keys")
        .select("*")
        .eq("version_id", successful.value.id);
      expect(keys.error).toBeNull();
      expect(keys.data).toEqual([]);
    });
    it("editing a published assessment creates a new draft and version without mutating the original", async () => {
      const first = await saveAssessmentDraft(teacher, draftFixture());
      const published = await publishAssessment(teacher, {
        draftId: first.id,
        expectedRevision: first.revision,
        audience: audienceFixture(),
      });
      const frozen = await getStudentAssessment(student, published.id);
      const current = await getTeacherAssessment(teacher, first.id);
      const revision = await saveAssessmentDraft(teacher, { ...current, title: "Título revisado" });
      expect(revision.id).not.toBe(first.id);
      expect(revision.state).toBe("draft");
      expect(revision.parentVersionId).toBe(published.id);
      const second = await publishAssessment(teacher, {
        draftId: revision.id,
        expectedRevision: revision.revision,
        audience: audienceFixture(),
      });
      expect(second.id).not.toBe(published.id);
      expect(await getStudentAssessment(student, published.id)).toEqual(frozen);
      const privileged = await localFixtureClient(ids.teacher, "service_role");
      expect(
        (
          await privileged
            .from("assessment_versions")
            .update({ sources: [] })
            .eq("id", published.id)
        ).error?.message,
      ).toBe("CONFLICT");
      expect(
        (
          await privileged
            .from("assessment_answer_keys")
            .update({ answer_key: {} })
            .eq("version_id", published.id)
        ).error?.message,
      ).toBe("CONFLICT");
      expect(
        (
          await privileged
            .from("assessment_student_versions")
            .update({ public_doc: {} })
            .eq("id", published.id)
        ).error?.message,
      ).toBe("CONFLICT");
      expect(await getStudentAssessment(student, published.id)).toEqual(frozen);
    });
    it("denies a recipient from another course or outside the draft class and rejects forged source content", async () => {
      const draft = await saveAssessmentDraft(teacher, draftFixture());
      await expect(
        publishAssessment(teacher, {
          draftId: draft.id,
          expectedRevision: draft.revision,
          audience: { ...audienceFixture(), studentIds: [ids.studentB] },
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      const { saveCatalogEntity } = await import("@/lib/academy/catalog.server");
      const groupId = randomUUID();
      await saveCatalogEntity(await context(ids.admin), {
        entity: "class",
        expectedRevision: 0,
        record: {
          id: groupId,
          courseId: ids.courseA,
          title: "Turma delimitada",
          status: "active",
          revision: 1,
        },
      });
      const classDraft = await saveAssessmentDraft(teacher, {
        ...draftFixture(),
        classId: groupId,
      });
      await expect(
        publishAssessment(teacher, {
          draftId: classDraft.id,
          expectedRevision: classDraft.revision,
          audience: audienceFixture(),
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      const forged = draftFixture();
      forged.sources[0]!.text = "Texto inventado";
      await expect(saveAssessmentDraft(teacher, forged)).rejects.toMatchObject({
        code: "INVALID_INPUT",
      });
    });
    it("rechecks membership for reads and denies unassigned authoring", async () => {
      await expect(
        saveAssessmentDraft(await context(ids.unassignedTeacher), draftFixture()),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(saveAssessmentDraft(student, draftFixture())).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
      const draft = await saveAssessmentDraft(teacher, draftFixture());
      const version = await publishAssessment(teacher, {
        draftId: draft.id,
        expectedRevision: draft.revision,
        audience: audienceFixture(),
      });
      await expect(
        getStudentAssessment(await context(ids.studentB), version.id),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    });
    it("requires a human session to publish and preserves a newer draft on stale save", async () => {
      const draft = await saveAssessmentDraft(teacher, draftFixture());
      const updated = await saveAssessmentDraft(teacher, { ...draft, title: "Edição confirmada" });
      await expect(
        saveAssessmentDraft(teacher, { ...draft, title: "Edição atrasada" }),
      ).rejects.toMatchObject({ code: "CONFLICT" });
      expect((await getTeacherAssessment(teacher, draft.id)).title).toBe("Edição confirmada");
      await expect(
        publishAssessment(
          { ...teacher, execution: { mode: "worker", jobId: randomUUID() } },
          { draftId: updated.id, expectedRevision: updated.revision, audience: audienceFixture() },
        ),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    });
    it("denies both the DTO and direct public row before the scheduled release", async () => {
      const draft = await saveAssessmentDraft(teacher, draftFixture());
      const version = await publishAssessment(teacher, {
        draftId: draft.id,
        expectedRevision: draft.revision,
        audience: { ...audienceFixture(), availableAt: "2099-01-01T00:00:00.000Z" },
      });
      await expect(getStudentAssessment(student, version.id)).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
      expect(
        (
          await student.supabase
            .from("assessment_student_versions")
            .select("public_doc")
            .eq("id", version.id)
        ).data,
      ).toEqual([]);
    });
  },
);
