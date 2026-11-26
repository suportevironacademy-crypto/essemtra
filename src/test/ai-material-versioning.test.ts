import { randomUUID } from "node:crypto";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { supportFixture, configureSupportAi } from "./fixtures/ai-support-context";
import { getCatalog, saveCatalogEntity } from "@/lib/academy/catalog.server";
import { lessonSchema } from "@/lib/academy/contracts";
import { publishLesson, endLiveLesson } from "@/lib/academy/events.server";
import {
  createMaterialUpload,
  getLessonSources,
  getMaterialDownload,
  removeMaterial,
  requestMaterialExtraction,
} from "@/lib/ai/materials.server";
import { runAiJob } from "@/lib/ai/jobs.server";
import { getAiConfig, saveAiConfig } from "@/lib/ai/config.server";
import { requestContentIndex, searchMaterials } from "@/lib/ai/retrieval.server";
import { dispatchAiEvent } from "@/lib/ai/automation.server";
vi.mock("@/lib/assessments/deadline-dispatch.server", () => ({
  dispatchAttemptDeadline: async () => `fixture-${randomUUID()}`,
}));
vi.mock("@/lib/ai/dispatch.server", () => ({
  dispatchAiWorkflow: async () => `fixture-material-${randomUUID()}`,
}));
vi.mock("@/lib/ai/event-dispatch.server", () => ({
  dispatchAiEventWorkflow: async () => `fixture-event-${randomUUID()}`,
}));
describe.skipIf(!process.env["VYRON_TEST_DATABASE_URL"])(
  "material continuity across lesson versions",
  () => {
    let fixture: Awaited<ReturnType<typeof supportFixture>>;
    beforeAll(async () => {
      fixture = await supportFixture();
    });
    beforeEach(async () => {
      const config = await configureSupportAi(fixture.admin);
      await saveAiConfig(fixture.admin, {
        expectedVersion: config.version,
        patch: {
          permissions: { ...config.permissions, generate_exam: true, generate_exercise: true },
          automations: { onLessonPublished: true, onLiveEnded: true, onAttemptSubmitted: false },
        },
      });
      const network = globalThis.fetch;
      vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(input instanceof Request ? input.url : String(input));
        if (url.hostname !== "api.openai.com") return network(input, init);
        if (!url.pathname.endsWith("/embeddings"))
          throw Error("No generation needed to preserve a material.");
        const body = JSON.parse(String(init?.body)) as { input: string[] };
        return Response.json({
          object: "list",
          model: "fixture-support-embedding",
          data: body.input.map((_, index) => ({ index, object: "embedding", embedding: [1, 0] })),
          usage: { prompt_tokens: 4, total_tokens: 4 },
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
    it.each(["recorded", "live"] as const)(
      "preserves %s material on publication, edit and live ending without another blob or extraction",
      async (kind) => {
        let lesson = lessonSchema.parse(
          await saveCatalogEntity(fixture.teacher, {
            entity: "lesson",
            expectedRevision: 0,
            record: {
              ...fixture.lesson,
              id: randomUUID(),
              kind,
              status: "draft",
              body: "",
              transcript: "",
              version: 1,
            },
          }),
        );
        const bytes = new TextEncoder().encode(
          "Official attachment source is retained across every lesson version.",
        );
        const upload = await createMaterialUpload(fixture.teacher, {
          lessonId: lesson.id,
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
        const original = await getLessonSources(fixture.teacher, {
          courseId: lesson.courseId,
          lessonIds: [lesson.id],
        });
        expect(original).toHaveLength(1);
        const originalRows = (
          await fixture.service
            .from("ai_material_sources")
            .select("*")
            .eq("material_id", upload.material.id)
        ).data;
        lesson = await publishLesson(fixture.teacher, {
          lessonId: lesson.id,
          expectedVersion: lesson.version,
        });
        async function verifyCurrent() {
          const catalog = await getCatalog(fixture.student, {
            courseId: lesson.courseId,
            limit: 100,
          });
          const materials = catalog.materials.filter((row) => row.lessonId === lesson.id);
          expect(materials).toHaveLength(1);
          expect(materials[0]).toMatchObject({
            lessonVersion: lesson.version,
            extractionStatus: "ready",
            storagePath: upload.path,
          });
          const sources = await getLessonSources(fixture.student, {
            courseId: lesson.courseId,
            lessonIds: [lesson.id],
          });
          expect(sources).toEqual([
            expect.objectContaining({
              text: original[0]!.text,
              contentHash: original[0]!.contentHash,
              lessonVersion: lesson.version,
              materialId: materials[0]!.id,
            }),
          ]);
          expect(sources[0]!.id).not.toBe(original[0]!.id);
          expect(
            (await fetch((await getMaterialDownload(fixture.student, materials[0]!.id)).url))
              .status,
          ).toBe(200);
          expect(
            (
              await fixture.service
                .from("ai_material_sources")
                .select("*")
                .eq("material_id", upload.material.id)
            ).data,
          ).toEqual(originalRows);
          return materials[0]!;
        }
        await verifyCurrent();
        lesson = lessonSchema.parse(
          await saveCatalogEntity(fixture.teacher, {
            entity: "lesson",
            expectedRevision: lesson.version,
            record: { ...lesson, title: "Updated title, same attachment" },
          }),
        );
        await verifyCurrent();
        if (kind === "live") {
          lesson = await endLiveLesson(fixture.teacher, {
            lessonId: lesson.id,
            expectedVersion: lesson.version,
          });
          await verifyCurrent();
        }
        const event = (
          await fixture.service
            .from("ai_domain_events")
            .select("id")
            .eq("entity_id", lesson.id)
            .eq("entity_version", lesson.version)
            .single()
        ).data!;
        expect((await dispatchAiEvent(event.id)).jobId).toEqual(expect.any(String));
        await runAiJob(
          (
            await requestContentIndex(fixture.teacher, {
              courseId: lesson.courseId,
              embeddingConfigVersion: (await getAiConfig(fixture.admin)).version,
            })
          ).id,
        );
        expect(
          (
            await searchMaterials(fixture.student, {
              query: "Official attachment",
              courseId: lesson.courseId,
              limit: 10,
            })
          ).some((row) => row.lessonId === lesson.id),
        ).toBe(true);
        expect(
          (
            await fixture.service.storage
              .from("academy-materials")
              .list(`${lesson.id}/${upload.material.id}`)
          ).data,
        ).toHaveLength(1);
        const material = await verifyCurrent();
        await removeMaterial(fixture.teacher, material.id);
        lesson = lessonSchema.parse(
          await saveCatalogEntity(fixture.teacher, {
            entity: "lesson",
            expectedRevision: lesson.version,
            record: { ...lesson, title: "Removed attachment stays removed" },
          }),
        );
        expect(
          await getLessonSources(fixture.student, {
            courseId: lesson.courseId,
            lessonIds: [lesson.id],
          }),
        ).toEqual([]);
        expect(
          (
            await getCatalog(fixture.student, { courseId: lesson.courseId, limit: 100 })
          ).materials.filter((row) => row.lessonId === lesson.id),
        ).toEqual([]);
      },
      15000,
    );
  },
);
