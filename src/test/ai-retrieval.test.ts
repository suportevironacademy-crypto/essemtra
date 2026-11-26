import { createHash, randomUUID } from "node:crypto";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  chunkSource,
  requestContentIndex,
  searchLessons,
  getAuthorizedSources,
} from "@/lib/ai/retrieval.server";
import { embedWithUsage } from "@/lib/ai/usage.server";
import { getAiConfig, saveAiConfig, replaceProviderSecret } from "@/lib/ai/config.server";
import { getAiJob, retryAiJob, runAiJob } from "@/lib/ai/jobs.server";
import { actorFromContext } from "@/lib/ai/policy.server";
import { saveCatalogEntity } from "@/lib/academy/catalog.server";
import {
  courseSchema,
  enrollmentSchema,
  lessonSchema,
  moduleSchema,
} from "@/lib/academy/contracts";
import type { AiPolicyContext } from "@/lib/ai/contracts";
import {
  configureLocalServerEnvironment,
  fixtureIds as ids,
  localFixtureClient,
} from "./fixtures/ai-foundation";
vi.mock("@/lib/ai/dispatch.server", () => ({
  dispatchAiWorkflow: async () => `fixture-index-${randomUUID()}`,
  aiWorkflowState: async () => "failed",
}));
describe("stable source chunking", () => {
  it("bounds chunks and keeps overlap, original source identity, page and hash", () => {
    const text =
        "Parágrafo oficial sobre recebimentos. ".repeat(45) +
        "\n\n" +
        "Outra parte do material. ".repeat(70),
      contentHash = createHash("sha256").update(text).digest("hex");
    const source = {
      id: `material:${randomUUID()}:1:2:${contentHash}`,
      lessonId: ids.lessonA,
      lessonVersion: 1,
      materialId: randomUUID(),
      page: 2,
      text,
      contentHash,
    };
    const chunks = chunkSource(source);
    expect(chunks.length).toBeGreaterThan(2);
    expect(
      chunks.every(
        (chunk) =>
          chunk.text.length <= 1200 &&
          chunk.source.id === source.id &&
          chunk.source.page === 2 &&
          chunk.source.contentHash === contentHash,
      ),
    ).toBe(true);
    expect(chunks[1]!.text.startsWith(chunks[0]!.text.slice(-200))).toBe(true);
    expect(chunkSource(source)).toEqual(chunks);
  });
});
describe.skipIf(!process.env["VYRON_TEST_DATABASE_URL"])(
  "authorized exact semantic retrieval",
  () => {
    let teacher: AiPolicyContext,
      admin: AiPolicyContext,
      student: AiPolicyContext,
      other: AiPolicyContext,
      version = 0;
    let bad: "none" | "dimension" | "zero" = "none",
      transientAt = 0;
    const calls: { model: string; text: string }[] = [];
    beforeAll(async () => {
      await configureLocalServerEnvironment();
      const context = async (userId: string): Promise<AiPolicyContext> => {
        const supabase = await localFixtureClient(userId);
        return {
          actor: await actorFromContext({ userId, supabase }),
          supabase,
          execution: { mode: "session" },
        };
      };
      const service = await localFixtureClient(ids.admin, "service_role");
      const users = await Promise.all(
        [1, 2].map(async () => {
          const created = await service.auth.admin.createUser({
            email: `retrieval-${randomUUID()}@vyron.test`,
            email_confirm: true,
          });
          if (created.error || !created.data.user)
            throw Error("Local retrieval identity fixture failed.");
          expect(
            (
              await service
                .from("user_roles")
                .upsert(
                  { user_id: created.data.user.id, role: "aluno" },
                  { onConflict: "user_id,role" },
                )
            ).error,
          ).toBeNull();
          return created.data.user.id;
        }),
      );
      [teacher, admin, student, other] = await Promise.all([
        context(ids.teacher),
        context(ids.admin),
        context(users[0]!),
        context(users[1]!),
      ]);
    });
    async function configure(model = "fixture-semantic-v2", dimension = 2) {
      const current = await getAiConfig(admin);
      const configured = await saveAiConfig(admin, {
        expectedVersion: current.version,
        patch: {
          enabled: false,
          generation: { provider: "openai", model: "fixture-generation" },
          embeddings: { provider: "openai", model, dimension },
          limits: {
            ...current.limits,
            globalDailyRequests: 100000,
            userDailyRequests: 100000,
            requestsPerMinute: 10000,
            maxConcurrent: 10,
            maxInputTokens: 100000,
            maxOutputTokens: 3000,
            dailyBudgetMicros: null,
          },
          permissions: { ...current.permissions, search_lessons: true, search_materials: true },
        },
      });
      const service = await localFixtureClient(ids.admin, "service_role");
      expect(
        (
          await service.rpc("ai_record_connection", {
            p_actor: ids.admin,
            p_version: configured.version,
            p_connection: {
              status: "ok",
              configVersion: configured.version,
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
      version = (
        await saveAiConfig(admin, { expectedVersion: configured.version, patch: { enabled: true } })
      ).version;
    }
    beforeEach(async () => {
      await replaceProviderSecret(admin, { provider: "openai", secret: "fixture-semantic-secret" });
      await configure();
      bad = "none";
      transientAt = 0;
      calls.length = 0;
      const network = globalThis.fetch;
      vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(input instanceof Request ? input.url : String(input));
        if (url.hostname !== "api.openai.com") return network(input, init);
        const body = JSON.parse(String(init?.body)) as { model: string; input: string[] };
        const data = body.input.map((text, index) => {
          calls.push({ model: body.model, text });
          const target = /recebimentos|compromissos|vencimento/.test(text),
            dimension = body.model.endsWith("v3") && bad !== "dimension" ? 3 : 2;
          const vector = bad === "zero" ? [0, 0] : target ? [1, 0] : [0, 1];
          return {
            object: "embedding",
            index,
            embedding: dimension === 3 ? [...vector, 0.1] : vector,
          };
        });
        if (transientAt && calls.length === transientAt) {
          transientAt = 0;
          return new Response("temporarily unavailable", { status: 503 });
        }
        return Response.json({
          object: "list",
          data,
          model: body.model,
          usage: { prompt_tokens: 7, total_tokens: 7 },
        });
      });
    });
    afterEach(async () => {
      vi.unstubAllGlobals();
      const current = await getAiConfig(admin);
      await saveAiConfig(admin, { expectedVersion: current.version, patch: { enabled: false } });
    });
    async function corpus(studentId = student.actor.userId) {
      const courseId = randomUUID(),
        moduleId = randomUUID(),
        lessonId = randomUUID(),
        enrollmentId = randomUUID();
      const course = courseSchema.parse(
        await saveCatalogEntity(admin, {
          entity: "course",
          expectedRevision: 0,
          record: {
            id: courseId,
            revision: 1,
            slug: `semantic-${courseId}`,
            title: "Curso semântico controlado",
            language: "Português",
            level: "A1",
            description: "",
            status: "published",
          },
        }),
      );
      const module = moduleSchema.parse(
        await saveCatalogEntity(admin, {
          entity: "module",
          expectedRevision: 0,
          record: { id: moduleId, courseId, title: "Módulo controlado", position: 0, revision: 1 },
        }),
      );
      const lesson = lessonSchema.parse(
        await saveCatalogEntity(admin, {
          entity: "lesson",
          expectedRevision: 0,
          record: {
            id: lessonId,
            courseId,
            moduleId,
            classId: null,
            teacherUserId: null,
            kind: "recorded",
            title: "Gestão financeira",
            body: "Registre recebimentos e desembolsos, projete o saldo para identificar períodos negativos.",
            transcript: "",
            videoUrl: null,
            version: 1,
            status: "published",
            startsAt: null,
            endedAt: null,
            roomId: null,
            position: 0,
          },
        }),
      );
      await saveCatalogEntity(admin, {
        entity: "assignment",
        expectedRevision: 0,
        record: {
          id: randomUUID(),
          teacherUserId: ids.teacher,
          courseId,
          classId: null,
          active: true,
          revision: 1,
        },
      });
      const enrollment = enrollmentSchema.parse(
        await saveCatalogEntity(admin, {
          entity: "enrollment",
          expectedRevision: 0,
          record: {
            id: enrollmentId,
            studentUserId: studentId,
            courseId,
            classId: null,
            planId: null,
            status: "active",
            startsAt: null,
            endsAt: null,
            revision: 1,
          },
        }),
      );
      return { course, module, lesson, enrollment };
    }
    async function index(courseId: string) {
      const job = await requestContentIndex(teacher, { courseId, embeddingConfigVersion: version });
      await runAiJob(job.id);
      return getAiJob(teacher, job.id);
    }
    it("finds a lexical paraphrase through persisted vectors and excludes the other course/account", async () => {
      const a = await corpus(),
        b = await corpus(other.actor.userId);
      await index(a.course.id);
      await index(b.course.id);
      const found = await searchLessons(student, {
        query: "Consigo honrar compromissos no vencimento?",
        courseId: a.course.id,
        limit: 5,
      });
      expect(found[0]).toMatchObject({
        lessonId: a.lesson.id,
        courseId: a.course.id,
        title: a.lesson.title,
        url: `/aula/${a.lesson.id}`,
      });
      expect(found.every((hit) => hit.courseId !== b.course.id)).toBe(true);
      const sources = await getAuthorizedSources(student, found[0]!.sourceIds);
      expect(sources[0]?.text).toBe(a.lesson.body);
      await expect(
        searchLessons(other, { query: "compromissos", courseId: a.course.id, limit: 5 }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      const service = await localFixtureClient(ids.admin, "service_role");
      expect(
        (
          await service
            .from("ai_usage_events")
            .select("input_tokens,output_tokens")
            .like("model", "fixture-semantic-%")
        ).data?.some((event) => event.input_tokens === 7 && event.output_tokens === 0),
      ).toBe(true);
    });
    it("rechecks revoked enrollment and unpublished content after indexing", async () => {
      const a = await corpus();
      await index(a.course.id);
      const suspended = enrollmentSchema.parse(
        await saveCatalogEntity(admin, {
          entity: "enrollment",
          expectedRevision: a.enrollment.revision,
          record: { ...a.enrollment, status: "suspended" },
        }),
      );
      await expect(
        searchLessons(student, { query: "compromissos", courseId: a.course.id, limit: 5 }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      await saveCatalogEntity(admin, {
        entity: "enrollment",
        expectedRevision: suspended.revision,
        record: { ...suspended, status: "active" },
      });
      await saveCatalogEntity(admin, {
        entity: "lesson",
        expectedRevision: a.lesson.version,
        record: { ...a.lesson, status: "draft" },
      });
      expect(
        await searchLessons(student, { query: "compromissos", courseId: a.course.id, limit: 5 }),
      ).toEqual([]);
    });
    it("keeps an old authorized index usable during a dimension change and atomically activates only the complete rebuild", async () => {
      const a = await corpus();
      const first = await index(a.course.id);
      await configure("fixture-semantic-v3", 3);
      bad = "dimension";
      const next = await requestContentIndex(teacher, {
        courseId: a.course.id,
        embeddingConfigVersion: version,
      });
      await expect(runAiJob(next.id)).rejects.toMatchObject({ code: "INVALID_OUTPUT" });
      const oldResults = await searchLessons(student, {
        query: "compromissos",
        courseId: a.course.id,
        limit: 5,
      });
      expect(oldResults[0]?.lessonId).toBe(a.lesson.id);
      expect(calls.at(-1)?.model).toBe("fixture-semantic-v2");
      bad = "none";
      await configure("fixture-semantic-v3", 3);
      const replacement = await index(a.course.id);
      expect(replacement.status).toBe("succeeded");
      expect(
        (
          await searchLessons(student, { query: "compromissos", courseId: a.course.id, limit: 5 })
        )[0]?.lessonId,
      ).toBe(a.lesson.id);
      expect(calls.at(-1)?.model).toBe("fixture-semantic-v3");
      const service = await localFixtureClient(ids.admin, "service_role"),
        rows = await service
          .from("ai_content_indexes")
          .select("active,dimension")
          .eq("course_id", a.course.id);
      expect(rows.data?.filter((row) => row.active)).toEqual([{ active: true, dimension: 3 }]);
      expect(first.resultRef).not.toBe(replacement.resultRef);
    }, 15000);
    it("fails explicitly without an index or when search is disabled, and rejects zero/empty embeddings", async () => {
      const a = await corpus();
      await expect(
        searchLessons(student, { query: "compromissos", courseId: a.course.id, limit: 5 }),
      ).rejects.toMatchObject({ code: "INDEX_NOT_READY" });
      const built = await index(a.course.id);
      bad = "zero";
      await expect(
        searchLessons(student, { query: "compromissos", courseId: a.course.id, limit: 5 }),
      ).rejects.toMatchObject({ code: "INVALID_OUTPUT" });
      bad = "none";
      await expect(
        embedWithUsage(student, {
          requestId: randomUUID(),
          operation: "search_lessons",
          scope: { courseId: a.course.id, lessonIds: [] },
          configVersion: version,
          texts: [],
        }),
      ).rejects.toMatchObject({ code: "INVALID_INPUT" });
      const current = await getAiConfig(admin);
      await saveAiConfig(admin, {
        expectedVersion: current.version,
        patch: { permissions: { ...current.permissions, search_lessons: false } },
      });
      await expect(
        searchLessons(student, { query: "compromissos", courseId: a.course.id, limit: 5 }),
      ).rejects.toMatchObject({ code: "TOOL_DISABLED" });
      const direct = await student.supabase.rpc("ai_search_content", {
        p_index: built.resultRef!.slice("index:".length),
        p_vector: "[1,0]",
        p_limit: 5,
      });
      expect(direct.error?.message).toBe("TOOL_DISABLED");
    });
    it("resumes a transient interruption without embedding already confirmed chunks again", async () => {
      const a = await corpus();
      await saveCatalogEntity(admin, {
        entity: "lesson",
        expectedRevision: a.lesson.version,
        record: { ...a.lesson, body: a.lesson.body.repeat(35) },
      });
      transientAt = 2;
      const job = await requestContentIndex(teacher, {
        courseId: a.course.id,
        embeddingConfigVersion: version,
      });
      await expect(runAiJob(job.id)).rejects.toMatchObject({ code: "PROVIDER_UNAVAILABLE" });
      const firstText = calls[0]!.text;
      const service = await localFixtureClient(ids.admin, "service_role");
      const built = await service
        .from("ai_content_indexes")
        .select("id,active")
        .eq("job_id", job.id)
        .single();
      expect(built.data?.active).toBe(false);
      expect(
        (await service.from("ai_content_chunks").select("chunk_key").eq("index_id", built.data!.id))
          .data,
      ).toHaveLength(1);
      expect((await getAiJob(teacher, job.id)).progress).toBeGreaterThan(10);
      await retryAiJob(teacher, job.id);
      await runAiJob(job.id);
      expect(calls.filter((call) => call.text === firstText)).toHaveLength(1);
      expect((await getAiJob(teacher, job.id)).status).toBe("succeeded");
    }, 15000);
  },
);
