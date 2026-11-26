import { beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import {
  configureLocalServerEnvironment,
  fixtureIds as ids,
  localFixtureClient,
} from "./fixtures/ai-foundation";
import { newAssessment, type AiAssessment } from "@/components/vyron/assessment-model";
import { actorFromContext } from "@/lib/ai/policy.server";

const privateDoc = {
  ...newAssessment(`privacy-proof-${randomUUID()}`),
  createdAt: 0,
  title: "Avaliação oficial",
  theme: "Tema oficial",
  published: true,
  courseId: ids.courseA,
  classId: null,
  lessonIds: [ids.lessonA],
  questions: [
    {
      id: "q-1",
      q: "Explique o conteúdo da aula.",
      options: [],
      answer: "private-answer-sentinel",
      points: 10,
      rubric: "private-rubric-sentinel",
    },
  ],
  publication: {
    audience: "students" as const,
    studentIds: [ids.studentA],
    classLang: "Inglês",
    classLevel: "A1",
    availableAt: "2026-10-01T00:00:00Z",
    dueAt: "2027-10-01T00:00:00Z",
    duration: 30,
    attempts: 2,
    showGrade: true,
  },
};

describe("public assessment projection", () => {
  it("whitelists public fields and strips answer, rubric and recipient lists", async () => {
    const { toPublicAssessment } = await import("@/lib/assessments/public-view");
    const publicDoc = toPublicAssessment(privateDoc, "70000000-0000-4000-8000-000000000001");
    expect(JSON.stringify(publicDoc)).not.toContain("private-answer-sentinel");
    expect(JSON.stringify(publicDoc)).not.toContain("private-rubric-sentinel");
    expect(JSON.stringify(publicDoc)).not.toContain(ids.studentA);
    expect(publicDoc.questions[0]).toEqual({
      id: "q-1",
      q: "Explique o conteúdo da aula.",
      options: [],
      points: 10,
      kind: "essay",
    });
  });
});

describe.skipIf(!process.env["VYRON_TEST_DATABASE_URL"])(
  "assessment privacy through direct REST",
  () => {
    beforeAll(async () => {
      await configureLocalServerEnvironment();
      const service = await localFixtureClient(ids.admin, "service_role");
      const saved = await service
        .from("assessments")
        .upsert({ id: privateDoc.id, owner_id: ids.teacher, doc: privateDoc });
      expect(saved.error).toBeNull();
      const attempt = await service.from("attempts").upsert(
        {
          assessment_id: privateDoc.id,
          student_key: ids.studentA,
          seq: 99,
          responses: {},
          started_at: "2026-10-20T00:00:00Z",
          finished_at: "2026-10-20T00:15:00Z",
          score: 8.7,
          earned: 8.7,
          pending: true,
          released_at: null,
          reviewer_id: null,
        },
        { onConflict: "assessment_id,student_key,seq" },
      );
      expect(attempt.error).toBeNull();
    });
    it("never returns the private legacy document to a student", async () => {
      const student = await localFixtureClient(ids.studentA);
      const result = await student.from("assessments").select("doc").eq("id", privateDoc.id);
      expect(result.error).toBeNull();
      expect(result.data).toEqual([]);
      expect(JSON.stringify(result.data)).not.toContain("private-answer-sentinel");
    });
    it("never exposes a provisional grade through the raw attempts API", async () => {
      const student = await localFixtureClient(ids.studentA);
      const result = await student
        .from("attempts")
        .select("score,earned,feedback")
        .eq("assessment_id", privateDoc.id)
        .eq("seq", 99);
      expect(result.error).toBeNull();
      expect(result.data).toEqual([]);
    });
    it("preserves production admin-only legacy authoring through both server and direct RPC", async () => {
      const { saveLegacyAssessment, removeLegacyAssessment } =
        await import("@/lib/assessments/legacy.server");
      const context = async (userId: string) => {
        const supabase = await localFixtureClient(userId);
        return {
          actor: await actorFromContext({ userId, supabase }),
          supabase,
          execution: { mode: "session" as const },
        };
      };
      const teacher = await context(ids.teacher),
        admin = await context(ids.admin),
        doc = { ...privateDoc, id: `admin-only-${randomUUID()}`, published: false };
      await expect(saveLegacyAssessment(teacher, doc)).rejects.toMatchObject({ code: "FORBIDDEN" });
      expect(
        (await teacher.supabase.rpc("academy_save_legacy", { p_actor: ids.teacher, p_doc: doc }))
          .error,
      ).not.toBeNull();
      await expect(saveLegacyAssessment(admin, doc)).resolves.toMatchObject({ id: doc.id });
      await expect(removeLegacyAssessment(teacher, doc.id)).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
      await removeLegacyAssessment(admin, doc.id);
    });
    it("returns only an explicit UUID recipient with active enrollment", async () => {
      const { saveLegacyAssessment, getStudentAssessments } =
        await import("@/lib/assessments/legacy.server");
      const supabase = await localFixtureClient(ids.admin);
      const author = {
        actor: await actorFromContext({ userId: ids.admin, supabase }),
        supabase,
        execution: { mode: "session" as const },
      };
      await saveLegacyAssessment(author, privateDoc as AiAssessment);
      const makeContext = async (userId: string) => {
        const supabase = await localFixtureClient(userId);
        return {
          actor: await actorFromContext({ userId, supabase }),
          supabase,
          execution: { mode: "session" as const },
        };
      };
      const publicDocs = await getStudentAssessments(await makeContext(ids.studentA));
      expect(publicDocs.find((doc) => doc.id === privateDoc.id)?.questions[0]?.q).toBe(
        "Explique o conteúdo da aula.",
      );
      expect(JSON.stringify(publicDocs)).not.toContain("private-answer-sentinel");
      const direct = await (
        await localFixtureClient(ids.studentA)
      )
        .from("assessment_student_versions")
        .select("public_doc")
        .eq("assessment_id", privateDoc.id);
      expect(direct.error).toBeNull();
      expect(direct.data?.length).toBeGreaterThan(0);
      expect(JSON.stringify(direct.data)).not.toContain("private-answer-sentinel");
      expect(
        (
          await (
            await localFixtureClient(ids.studentB)
          )
            .from("assessment_student_versions")
            .select("public_doc")
            .eq("assessment_id", privateDoc.id)
        ).data,
      ).toEqual([]);
      expect(await getStudentAssessments(await makeContext(ids.studentB))).toEqual([]);
      await expect(
        saveLegacyAssessment(author, {
          ...privateDoc,
          id: "legacy-name-proof",
          publication: { ...privateDoc.publication, studentIds: ["joao"] },
        }),
      ).rejects.toMatchObject({ code: "INVALID_INPUT" });
    });
    it("allows withdrawal while keeping the published questions immutable", async () => {
      const { saveLegacyAssessment, getStudentAssessments } =
        await import("@/lib/assessments/legacy.server");
      const supabase = await localFixtureClient(ids.admin);
      const author = {
        actor: await actorFromContext({ userId: ids.admin, supabase }),
        supabase,
        execution: { mode: "session" as const },
      };
      await expect(
        saveLegacyAssessment(author, { ...privateDoc, published: false }),
      ).resolves.toMatchObject({ versionId: null });
      await expect(
        saveLegacyAssessment(author, {
          ...privateDoc,
          published: false,
          questions: [{ ...privateDoc.questions[0]!, q: "Changed after publication" }],
        }),
      ).rejects.toMatchObject({ code: "CONFLICT" });
      await saveLegacyAssessment(author, privateDoc);
      const student = await localFixtureClient(ids.studentA);
      expect(
        (
          await getStudentAssessments({
            actor: await actorFromContext({ userId: ids.studentA, supabase: student }),
            supabase: student,
            execution: { mode: "session" },
          })
        ).find((doc) => doc.id === privateDoc.id)?.questions[0]?.q,
      ).toBe("Explique o conteúdo da aula.");
    });
    it("computes objective points on the server and releases only after authorized staff review", async () => {
      const { saveLegacyAssessment, saveLegacyAttempt, getLegacyAttempts, reviewLegacyAttempt } =
        await import("@/lib/assessments/legacy.server");
      const id = `legacy-objective-${randomUUID()}`;
      const makeContext = async (userId: string) => {
        const supabase = await localFixtureClient(userId);
        return {
          actor: await actorFromContext({ userId, supabase }),
          supabase,
          execution: { mode: "session" as const },
        };
      };
      const reviewer = await makeContext(ids.admin),
        student = await makeContext(ids.studentA);
      await saveLegacyAssessment(reviewer, {
        ...privateDoc,
        id,
        questions: [
          { id: "q-a", q: "A?", options: ["A", "B"], answer: "A", points: 3 },
          { id: "q-b", q: "B?", options: ["A", "B"], answer: "B", points: 7 },
        ],
      });
      const started = await saveLegacyAttempt(student, {
        assessmentId: id,
        attemptId: null,
        responses: {},
        finish: false,
      });
      expect(started.finishedAt).toBeNull();
      const finished = await saveLegacyAttempt(student, {
        assessmentId: id,
        attemptId: started.id,
        responses: { 0: "A", 1: "A" },
        finish: true,
      });
      expect(finished.finishedAt).not.toBeNull();
      expect(finished.score).toBeNull();
      expect(finished.pending).toBe(true);
      const teacherView = (await getLegacyAttempts(reviewer)).find(
        (row) => row.assessmentId === id,
      )!;
      expect(teacherView.score).toBe(3);
      expect(teacherView.earned).toBe(3);
      await expect(
        reviewLegacyAttempt(student, {
          assessmentId: id,
          studentKey: ids.studentA,
          seq: 0,
          score: 10,
          feedback: "",
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await reviewLegacyAttempt(reviewer, {
        assessmentId: id,
        studentKey: ids.studentA,
        seq: 0,
        score: 3,
        feedback: "Revisão confirmada.",
      });
      const released = (await getLegacyAttempts(student)).find((row) => row.assessmentId === id)!;
      expect(released.score).toBe(3);
      expect(released.pending).toBe(false);
      expect(released.feedback).toBe("Revisão confirmada.");
    });
  },
);
