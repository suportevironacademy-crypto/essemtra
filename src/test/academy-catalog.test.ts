import { beforeAll, describe, expect, it } from "vitest";
import {
  configureLocalServerEnvironment,
  fixtureIds as ids,
  localFixtureClient,
} from "./fixtures/ai-foundation";
import { actorFromContext } from "@/lib/ai/policy.server";
import type { AiPolicyContext } from "@/lib/ai/contracts";
import {
  getCatalog,
  getLesson,
  completeLesson,
  saveCatalogEntity,
  setTeacherRole,
  getAcademyPeople,
} from "@/lib/academy/catalog.server";

async function ctx(userId: string): Promise<AiPolicyContext> {
  const supabase = await localFixtureClient(userId);
  return {
    actor: await actorFromContext({ userId, supabase }),
    supabase,
    execution: { mode: "session" },
  };
}

describe.skipIf(!process.env["VYRON_TEST_DATABASE_URL"])("official academy catalog", () => {
  let admin: AiPolicyContext, student: AiPolicyContext, teacher: AiPolicyContext;
  beforeAll(async () => {
    await configureLocalServerEnvironment();
    [admin, student, teacher] = await Promise.all([
      ctx(ids.admin),
      ctx(ids.studentA),
      ctx(ids.teacher),
    ]);
  });
  it("reads only enrolled lessons and denies another course", async () => {
    expect((await getLesson(student, ids.lessonA)).body).toBe("Official source A");
    await expect(getLesson(student, ids.lessonB)).rejects.toMatchObject({ code: "FORBIDDEN" });
    const page = await getCatalog(student, { limit: 10 });
    expect(page.lessons.map((row) => row.id)).toEqual([ids.lessonA]);
    expect(page.courses.map((row) => row.id)).toEqual([ids.courseA]);
  });
  it("keeps assignment revisions for a safe edit and rejects a stale editor", async () => {
    const page = await getCatalog(admin, { courseId: ids.courseA, limit: 100 });
    const assignment = page.assignments.find((row) => row.teacherUserId === ids.teacher)!;
    expect(assignment).toMatchObject({ revision: expect.any(Number) });
    const revision = assignment.revision;
    const changed = await saveCatalogEntity(admin, {
      entity: "assignment",
      expectedRevision: revision,
      record: assignment,
    });
    expect(changed).toMatchObject({ revision: revision + 1 });
    await expect(
      saveCatalogEntity(admin, {
        entity: "assignment",
        expectedRevision: revision,
        record: assignment,
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });
  it("resolves an authorized slug without relying on the first catalog page", async () => {
    const { getCatalogBySlug } = await import("@/lib/academy/catalog.server");
    expect((await getCatalogBySlug(student, "curso-a")).courses[0]?.id).toBe(ids.courseA);
    await expect(getCatalogBySlug(student, "curso-b")).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
  it("returns names only for students in the teacher assigned course", async () => {
    const { getCourseRoster } = await import("@/lib/academy/catalog.server");
    const roster = await getCourseRoster(teacher, { courseId: ids.courseA, limit: 20 });
    expect(roster.people).toContainEqual({ userId: ids.studentA, displayName: "Aluno A" });
    expect(roster.people.some((row) => row.userId === ids.studentB)).toBe(false);
    await expect(
      getCourseRoster(await ctx(ids.unassignedTeacher), { courseId: ids.courseA, limit: 20 }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      getCourseRoster(student, { courseId: ids.courseA, limit: 20 }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
  it("persists one completion when two sessions complete the same version", async () => {
    const secondSession = await ctx(ids.studentA);
    const [a, b] = await Promise.all([
      completeLesson(student, ids.lessonA, 1),
      completeLesson(secondSession, ids.lessonA, 1),
    ]);
    expect(a.completedAt).toBeTruthy();
    expect(a.completedAt).toBe(b.completedAt);
    const fresh = await getCatalog(await ctx(ids.studentA), { limit: 10 });
    expect(fresh.progress.filter((row) => row.lessonId === ids.lessonA)).toHaveLength(1);
    await expect(completeLesson(await ctx(ids.studentB), ids.lessonA, 1)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });
  it("preserves unknown plan price and rejects a stale concurrent update", async () => {
    const planId = "50000000-0000-4000-8000-000000000001";
    const plan = {
      id: planId,
      title: "Plano oficial",
      description: "",
      priceCents: null,
      currency: "BRL",
      active: true,
      revision: 1,
    };
    const existing = (await getCatalog(admin, { limit: 100 })).plans.find(
      (row) => row.id === planId,
    );
    if (!existing)
      await saveCatalogEntity(admin, { entity: "plan", record: plan, expectedRevision: 0 });
    const current = (await getCatalog(admin, { limit: 100 })).plans.find(
      (row) => row.id === planId,
    )!;
    expect(current.priceCents).toBeNull();
    await saveCatalogEntity(admin, {
      entity: "plan",
      record: { ...current, title: "Plano atualizado" },
      expectedRevision: current.revision,
    });
    await expect(
      saveCatalogEntity(admin, {
        entity: "plan",
        record: current,
        expectedRevision: current.revision,
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(
      saveCatalogEntity(teacher, { entity: "plan", record: plan, expectedRevision: 0 }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
  it("allows only administrators to manage the teacher role and never removes admin", async () => {
    await expect(
      setTeacherRole(teacher, { userId: ids.studentB, enabled: true }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await setTeacherRole(admin, { userId: ids.admin, enabled: true });
    await setTeacherRole(admin, { userId: ids.admin, enabled: false });
    const after = await actorFromContext({ userId: ids.admin, supabase: admin.supabase });
    expect(after.roles).toContain("admin");
    const people = await getAcademyPeople(admin, "aluno");
    expect(people.find((person) => person.userId === ids.studentA)).toEqual({
      userId: ids.studentA,
      displayName: "Aluno A",
      roles: ["aluno"],
    });
    expect(JSON.stringify(people)).not.toContain("@vyron.test");
    await expect(getAcademyPeople(student, "aluno")).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
  it("round-trips official content and enforces suspended enrollment and private material access", async () => {
    const courseId = "60000000-0000-4000-8000-000000000001",
      moduleId = "60000000-0000-4000-8000-000000000002";
    const lessonId = "60000000-0000-4000-8000-000000000003",
      enrollmentId = "60000000-0000-4000-8000-000000000004";
    const assignmentId = "60000000-0000-4000-8000-000000000005",
      materialId = "60000000-0000-4000-8000-000000000006";
    let page = await getCatalog(admin, { courseId, limit: 100 });
    if (!page.courses.length) {
      await saveCatalogEntity(admin, {
        entity: "course",
        expectedRevision: 0,
        record: {
          id: courseId,
          slug: "official-roundtrip",
          title: "Curso oficial",
          language: "Português",
          level: "A1",
          description: "",
          status: "published",
          revision: 1,
        },
      });
      await saveCatalogEntity(admin, {
        entity: "module",
        expectedRevision: 0,
        record: { id: moduleId, courseId, title: "Módulo oficial", position: 0, revision: 1 },
      });
      await saveCatalogEntity(admin, {
        entity: "assignment",
        expectedRevision: 0,
        record: {
          id: assignmentId,
          courseId,
          classId: null,
          teacherUserId: ids.teacher,
          active: true,
          revision: 1,
        },
      });
      await saveCatalogEntity(teacher, {
        entity: "lesson",
        expectedRevision: 0,
        record: {
          id: lessonId,
          courseId,
          moduleId,
          classId: null,
          teacherUserId: ids.teacher,
          kind: "recorded",
          title: "Aula oficial",
          body: "Este é o texto oficial cadastrado pelo professor.",
          transcript: "",
          videoUrl: null,
          version: 1,
          status: "published",
          startsAt: null,
          endedAt: null,
          roomId: null,
          position: 0,
        },
      });
      await saveCatalogEntity(teacher, {
        entity: "material",
        expectedRevision: 0,
        record: {
          id: materialId,
          lessonId,
          lessonVersion: 1,
          storagePath: null,
          mimeType: "text/plain",
          sizeBytes: 0,
          contentHash: null,
          extractionStatus: "pending",
        },
      });
    }
    page = await getCatalog(admin, { courseId, limit: 100 });
    const enrollment = page.enrollments.find((row) => row.id === enrollmentId);
    const record = {
      id: enrollmentId,
      studentUserId: ids.unassignedTeacher,
      courseId,
      classId: null,
      planId: null,
      status: "suspended" as const,
      startsAt: null,
      endsAt: null,
      revision: enrollment?.revision ?? 1,
    };
    await saveCatalogEntity(admin, {
      entity: "enrollment",
      record,
      expectedRevision: enrollment?.revision ?? 0,
    });
    const suspended = await ctx(ids.unassignedTeacher);
    await expect(getLesson(suspended, lessonId)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(getCatalog(suspended, { courseId, limit: 100 })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    const updated = (await getCatalog(admin, { courseId, limit: 100 })).enrollments.find(
      (row) => row.id === enrollmentId,
    )!;
    await saveCatalogEntity(admin, {
      entity: "enrollment",
      record: { ...updated, status: "active" },
      expectedRevision: updated.revision,
    });
    const fresh = await getCatalog(await ctx(ids.unassignedTeacher), { courseId, limit: 100 });
    expect(fresh.lessons[0]?.body).toBe("Este é o texto oficial cadastrado pelo professor.");
    expect(fresh.lessons[0]?.videoUrl).toBeNull();
    expect(fresh.materials.map((row) => row.id)).toEqual([materialId]);
    expect((await getCatalog(await ctx(ids.studentB), { limit: 100 })).materials).toHaveLength(0);
    await expect(
      saveCatalogEntity(student, {
        entity: "lesson",
        expectedRevision: 1,
        record: fresh.lessons[0]!,
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
