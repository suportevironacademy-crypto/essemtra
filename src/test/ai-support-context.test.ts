import { randomUUID } from "node:crypto";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getStudentContext } from "@/lib/ai/support-context.server";
import { getSupportTools } from "@/lib/ai/tools.server";
import { saveHelpArticle, searchHelp } from "@/lib/support/help.server";
import { getAiConfig, saveAiConfig } from "@/lib/ai/config.server";
import { saveCatalogEntity } from "@/lib/academy/catalog.server";
import { enrollmentSchema } from "@/lib/academy/contracts";
import { supportFixture, configureSupportAi } from "./fixtures/ai-support-context";
vi.mock("@/lib/assessments/deadline-dispatch.server", () => ({
  dispatchAttemptDeadline: async () => `fixture-${randomUUID()}`,
}));
vi.mock("@/lib/ai/dispatch.server", () => ({
  dispatchAiWorkflow: async () => `fixture-support-${randomUUID()}`,
  aiWorkflowState: async () => "failed",
}));
describe.skipIf(!process.env["VYRON_TEST_DATABASE_URL"])(
  "own support context and closed tools",
  () => {
    let fixture: Awaited<ReturnType<typeof supportFixture>>;
    beforeAll(async () => {
      fixture = await supportFixture();
    });
    beforeEach(async () => {
      await configureSupportAi(fixture.admin);
    });
    afterEach(async () => {
      vi.unstubAllGlobals();
      const current = await getAiConfig(fixture.admin);
      await saveAiConfig(fixture.admin, {
        expectedVersion: current.version,
        patch: { enabled: false },
      });
    });
    it("keeps a missing plan unknown, next live date real and submitted grades pending", async () => {
      const context = await getStudentContext(fixture.student);
      expect(context.plans).toEqual({ state: "not_recorded", data: null });
      expect(context.nextLessons.state).toBe("available");
      expect(context.nextLessons.data?.[0]?.lessonId).toBe(fixture.lesson.id);
      expect(Date.parse(context.nextLessons.data![0]!.startsAt)).toBe(
        Date.parse(fixture.lesson.startsAt!),
      );
      expect(context.grades.data).toMatchObject({ released: [], pendingCount: 1 });
      expect(JSON.stringify(context)).not.toMatch(/answerKey|awardedPoints|PRIVATE_GRADE|proposal/);
    });
    it("shows only own suspended membership and excludes its upcoming content", async () => {
      const suspended = await saveCatalogEntity(fixture.admin, {
        entity: "enrollment",
        expectedRevision: fixture.enrollment.revision,
        record: { ...fixture.enrollment, status: "suspended" },
      });
      try {
        const context = await getStudentContext(fixture.student);
        expect(context.enrollments.data?.[0]?.status).toBe("suspended");
        expect(context.nextLessons).toEqual({ state: "not_recorded", data: null });
      } finally {
        await saveCatalogEntity(fixture.admin, {
          entity: "enrollment",
          expectedRevision: "revision" in suspended ? suspended.revision : 0,
          record: { ...fixture.enrollment, status: "active" },
        });
      }
    });
    it("omits disabled grades from aggregate and tools, and rejects model-supplied identity", async () => {
      const current = await getAiConfig(fixture.admin);
      await saveAiConfig(fixture.admin, {
        expectedVersion: current.version,
        patch: { permissions: { ...current.permissions, read_grades: false } },
      });
      expect((await getStudentContext(fixture.student)).grades).toEqual({
        state: "not_permitted",
        data: null,
      });
      const tools = await getSupportTools(fixture.student, { lessonIds: [] });
      expect(tools["read_grades"]).toBeUndefined();
      for (const forbidden of [
        "publish_assessment",
        "release_grade",
        "sql",
        "execute_sql",
        "fetch_url",
      ])
        expect(tools[forbidden]).toBeUndefined();
      const schema = tools["read_student_context"]!.inputSchema as {
        safeParse: (input: unknown) => { success: boolean };
      };
      expect(schema.safeParse({ userId: "10000000-0000-4000-8000-000000000002" }).success).toBe(
        false,
      );
      const tool = tools["read_plan"]!,
        execute = tool.execute!;
      const off = await getAiConfig(fixture.admin);
      await saveAiConfig(fixture.admin, {
        expectedVersion: off.version,
        patch: { permissions: { ...off.permissions, read_plan: false } },
      });
      await expect(
        execute({}, { toolCallId: "fixture-call", messages: [], context: {} }),
      ).rejects.toMatchObject({ code: "TOOL_DISABLED" });
    });
    it("publishes administrative help with CAS and keeps drafts private", async () => {
      const article = {
        id: randomUUID(),
        revision: 0,
        slug: `recovery-${randomUUID()}`,
        title: "Recuperar acesso à conta",
        body: "Use a recuperação de acesso pela tela de entrada. A equipe de atendimento acompanha o chamado na plataforma.",
        tags: ["acesso"],
        status: "draft" as const,
      };
      const draft = await saveHelpArticle(fixture.admin, article);
      expect(
        (await searchHelp(fixture.student, "recuperação acesso")).some(
          (row) => row.id === draft.id,
        ),
      ).toBe(false);
      await expect(saveHelpArticle(fixture.student, article)).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
      const published = await saveHelpArticle(fixture.admin, { ...draft, status: "published" });
      expect(
        (await searchHelp(fixture.student, "recuperação acesso")).some(
          (row) => row.id === published.id,
        ),
      ).toBe(true);
      await expect(
        saveHelpArticle(fixture.admin, { ...draft, status: "published" }),
      ).rejects.toMatchObject({ code: "CONFLICT" });
    });
    it("uses the independently enabled analyze_answers operation without requiring analyze_attempt", async () => {
      const current = await getAiConfig(fixture.admin);
      await saveAiConfig(fixture.admin, {
        expectedVersion: current.version,
        patch: {
          permissions: { ...current.permissions, analyze_answers: true, analyze_attempt: false },
        },
      });
      const tools = await getSupportTools(fixture.teacher, {
        courseId: fixture.lesson.courseId,
        lessonIds: [fixture.lesson.id],
      });
      const queued = (await tools["analyze_answers"]!.execute!(
        { attemptId: fixture.attempt.id },
        { toolCallId: "analysis-fixture", messages: [], context: {} },
      )) as { jobId: string };
      const { getAiJob, runAiJob } = await import("@/lib/ai/jobs.server");
      expect((await getAiJob(fixture.teacher, queued.jobId)).operation).toBe("analyze_answers");
      await runAiJob(queued.jobId);
      expect((await getAiJob(fixture.teacher, queued.jobId)).status).toBe("succeeded");
      expect((await getStudentContext(fixture.student)).grades.data).toMatchObject({
        released: [],
        pendingCount: 1,
      });
    }, 15000);
    it("keeps the recorded plan price unknown and only proposes human escalation", async () => {
      const planId = randomUUID();
      await saveCatalogEntity(fixture.admin, {
        entity: "plan",
        expectedRevision: 0,
        record: {
          id: planId,
          title: "Plano sem preço cadastrado",
          description: "",
          priceCents: null,
          currency: "BRL",
          active: true,
          revision: 1,
        },
      });
      const current = await fixture.service
        .from("academy_course_enrollments")
        .select("revision")
        .eq("id", fixture.enrollment.id)
        .single();
      const linked = enrollmentSchema.parse(
        await saveCatalogEntity(fixture.admin, {
          entity: "enrollment",
          expectedRevision: current.data!.revision,
          record: { ...fixture.enrollment, planId },
        }),
      );
      try {
        const context = await getStudentContext(fixture.student);
        expect(context.plans.data?.[0]?.priceCents).toBeNull();
        expect(context.plans.data?.[0]?.title).toBe("Plano sem preço cadastrado");
        const tools = await getSupportTools(fixture.student, { lessonIds: [] });
        expect(
          await tools["create_ticket"]!.execute!(
            {},
            { toolCallId: "handoff-fixture", messages: [], context: {} },
          ),
        ).toEqual({ requiresConfirmation: true, action: "open_ticket_confirmation" });
      } finally {
        await saveCatalogEntity(fixture.admin, {
          entity: "enrollment",
          expectedRevision: linked.revision,
          record: { ...linked, planId: null },
        });
      }
    });
    it("searches only extracted material chunks when lesson search is disabled", async () => {
      const network = globalThis.fetch;
      vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(input instanceof Request ? input.url : String(input));
        if (url.hostname !== "api.openai.com") return network(input, init);
        if (!url.pathname.endsWith("/embeddings"))
          throw Error("Unexpected model call in controlled material search.");
        return Response.json({
          object: "list",
          model: "fixture-support-embedding",
          data: [{ index: 0, object: "embedding", embedding: [1, 0] }],
          usage: { prompt_tokens: 4, total_tokens: 4 },
        });
      });
      const { createMaterialUpload, requestMaterialExtraction } =
        await import("@/lib/ai/materials.server");
      const { requestContentIndex, searchMaterials, searchLessons } =
        await import("@/lib/ai/retrieval.server");
      const { runAiJob } = await import("@/lib/ai/jobs.server");
      const bytes = new TextEncoder().encode("Arquivo oficial: registre o saldo de caixa.");
      const upload = await createMaterialUpload(fixture.teacher, {
        lessonId: fixture.lesson.id,
        mimeType: "text/plain",
        sizeBytes: bytes.length,
      });
      expect(
        (
          await fixture.teacher.supabase.storage
            .from("academy-materials")
            .uploadToSignedUrl(upload.path, upload.token, bytes, { contentType: "text/plain" })
        ).error,
      ).toBeNull();
      await runAiJob((await requestMaterialExtraction(fixture.teacher, upload.material.id)).id);
      await runAiJob(
        (
          await requestContentIndex(fixture.teacher, {
            courseId: fixture.lesson.courseId,
            embeddingConfigVersion: (await getAiConfig(fixture.admin)).version,
          })
        ).id,
      );
      const current = await getAiConfig(fixture.admin);
      await saveAiConfig(fixture.admin, {
        expectedVersion: current.version,
        patch: {
          permissions: { ...current.permissions, search_lessons: false, search_materials: true },
        },
      });
      const hits = await searchMaterials(fixture.student, {
        query: "arquivo",
        courseId: fixture.lesson.courseId,
        limit: 5,
      });
      expect(hits[0]?.sourceIds).toEqual([
        expect.stringContaining(`material:${upload.material.id}:`),
      ]);
      await expect(
        searchLessons(fixture.student, {
          query: "arquivo",
          courseId: fixture.lesson.courseId,
          limit: 5,
        }),
      ).rejects.toMatchObject({ code: "TOOL_DISABLED" });
    }, 15000);
  },
);
