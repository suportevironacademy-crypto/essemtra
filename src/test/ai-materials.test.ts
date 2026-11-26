import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  createMaterialUpload,
  getMaterialDownload,
  parseMaterialBytes,
  requestMaterialExtraction,
  getLessonSources,
  removeMaterial,
} from "@/lib/ai/materials.server";
import { runAiJob, getAiJob } from "@/lib/ai/jobs.server";
import { actorFromContext } from "@/lib/ai/policy.server";
import type { AiPolicyContext } from "@/lib/ai/contracts";
import {
  configureLocalServerEnvironment,
  fixtureIds as ids,
  localFixtureClient,
} from "./fixtures/ai-foundation";
import { pdfFixture } from "./fixtures/ai-support";
vi.mock("@/lib/ai/dispatch.server", () => ({
  dispatchAiWorkflow: async () => `fixture-material-${randomUUID()}`,
}));
describe("bounded material parser", () => {
  it("preserves actual UTF-8 text and textual PDF page numbers", async () => {
    expect(
      await parseMaterialBytes(
        new TextEncoder().encode("  Conteúdo oficial com acentos.\n"),
        "text/plain",
      ),
    ).toMatchObject({
      status: "ready",
      pages: [{ page: 1, text: "  Conteúdo oficial com acentos.\n" }],
    });
    const pdf = await parseMaterialBytes(
      pdfFixture(["Cash flow source page one", "Official page two"]),
      "application/pdf",
    );
    expect(pdf.status).toBe("ready");
    expect(pdf.pages).toEqual([
      { page: 1, text: "Cash flow source page one" },
      { page: 2, text: "Official page two" },
    ]);
  });
  it("marks empty and protected PDFs as needing content, never ready", async () => {
    expect(await parseMaterialBytes(pdfFixture([""]), "application/pdf")).toMatchObject({
      status: "needs_content",
      error: "no_text",
      pages: [],
    });
    expect(await parseMaterialBytes(pdfFixture(["Secret"], true), "application/pdf")).toMatchObject(
      { status: "needs_content", error: "password_required", pages: [] },
    );
  });
  it("rejects corrupt PDFs, unsupported types and invalid UTF-8 without inventing text", async () => {
    expect(
      await parseMaterialBytes(new TextEncoder().encode("not a PDF"), "application/pdf"),
    ).toMatchObject({ status: "failed", pages: [] });
    await expect(parseMaterialBytes(new Uint8Array([0xff]), "text/plain")).resolves.toMatchObject({
      status: "failed",
      pages: [],
    });
    await expect(parseMaterialBytes(new Uint8Array([0]), "image/png")).rejects.toMatchObject({
      code: "INVALID_INPUT",
    });
  });
  it("rejects 20 MiB + 1 bytes and 201 pages before text extraction", async () => {
    expect(
      await parseMaterialBytes(new Uint8Array(20 * 1024 * 1024 + 1), "application/pdf"),
    ).toMatchObject({ status: "failed", error: "too_large", pages: [] });
    expect(
      await parseMaterialBytes(
        pdfFixture(Array(201).fill("No text may be extracted")),
        "application/pdf",
      ),
    ).toMatchObject({ status: "failed", error: "too_many_pages", pages: [] });
  });
});
describe.skipIf(!process.env["VYRON_TEST_DATABASE_URL"])(
  "private versioned learning materials",
  () => {
    let teacher: AiPolicyContext, student: AiPolicyContext, other: AiPolicyContext;
    const uploadTokens = new Map<string, string>();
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
      [teacher, student, other] = await Promise.all([
        context(ids.teacher),
        context(ids.studentA),
        context(ids.studentB),
      ]);
    });
    async function upload(
      bytes: Uint8Array,
      mimeType: "application/pdf" | "text/plain" = "application/pdf",
    ) {
      const prepared = await createMaterialUpload(teacher, {
        lessonId: ids.lessonA,
        mimeType,
        sizeBytes: bytes.byteLength,
      });
      expect(
        (
          await teacher.supabase.storage
            .from("academy-materials")
            .uploadToSignedUrl(prepared.path, prepared.token, bytes, { contentType: mimeType })
        ).error,
      ).toBeNull();
      uploadTokens.set(prepared.material.id, prepared.token);
      return prepared.material;
    }
    it("extracts an actual signed upload, persists hashes/sources and allows only fresh authorized downloads", async () => {
      const material = await upload(
        pdfFixture(["Actual uploaded teaching source", "Second official page"]),
      );
      expect(
        (await getLessonSources(teacher, { courseId: ids.courseA, lessonIds: [ids.lessonA] })).some(
          (s) => s.materialId === material.id,
        ),
      ).toBe(false);
      const job = await requestMaterialExtraction(teacher, material.id);
      await runAiJob(job.id);
      expect(await getAiJob(teacher, job.id)).toMatchObject({
        status: "succeeded",
        resultRef: `material:${material.id}`,
      });
      const sources = (
        await getLessonSources(student, { courseId: ids.courseA, lessonIds: [ids.lessonA] })
      ).filter((s) => s.materialId === material.id);
      expect(sources).toHaveLength(2);
      expect(sources[1]).toMatchObject({ page: 2, lessonVersion: 1, text: "Second official page" });
      expect(sources[0]?.contentHash).toMatch(/^[a-f0-9]{64}$/);
      const download = await getMaterialDownload(student, material.id);
      expect((await fetch(download.url)).status).toBe(200);
      await expect(getMaterialDownload(other, material.id)).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
      await expect(
        createMaterialUpload(student, {
          lessonId: ids.lessonA,
          mimeType: "application/pdf",
          sizeBytes: 10,
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
      expect(
        (
          await teacher.supabase.storage
            .from("academy-materials")
            .uploadToSignedUrl(
              material.storagePath!,
              uploadTokens.get(material.id)!,
              new Uint8Array([1]),
              { contentType: "application/pdf" },
            )
        ).error,
      ).not.toBeNull();
      await removeMaterial(teacher, material.id);
      expect(
        (await getLessonSources(student, { courseId: ids.courseA, lessonIds: [ids.lessonA] })).some(
          (s) => s.materialId === material.id,
        ),
      ).toBe(false);
      await expect(getMaterialDownload(student, material.id)).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
    });
    it("keeps uploaded files and persisted needs_content/failed states after extraction", async () => {
      for (const bytes of [
        pdfFixture([""]),
        pdfFixture(["Protected"], true),
        new TextEncoder().encode("corrupt"),
      ]) {
        const material = await upload(bytes);
        const job = await requestMaterialExtraction(teacher, material.id);
        await runAiJob(job.id);
        const persisted = await teacher.supabase
          .from("academy_materials")
          .select("extraction_status,content_hash,extraction_error")
          .eq("id", material.id)
          .single();
        expect(persisted.data?.extraction_status).toBe(
          bytes[0] === 0x25 ? "needs_content" : "failed",
        );
        expect(persisted.data?.content_hash).toMatch(/^[a-f0-9]{64}$/);
        expect(persisted.data?.extraction_error).toBeTruthy();
        expect((await fetch((await getMaterialDownload(teacher, material.id)).url)).status).toBe(
          200,
        );
      }
    });
    it("denies oversized metadata and immutable path substitution", async () => {
      await expect(
        createMaterialUpload(teacher, {
          lessonId: ids.lessonA,
          mimeType: "application/pdf",
          sizeBytes: 20 * 1024 * 1024 + 1,
        }),
      ).rejects.toMatchObject({ code: "INVALID_INPUT" });
      const material = await upload(
        new TextEncoder().encode("Official uploaded plain text"),
        "text/plain",
      );
      const { saveCatalogEntity } = await import("@/lib/academy/catalog.server");
      await expect(
        saveCatalogEntity(teacher, {
          entity: "material",
          expectedRevision: 1,
          record: { ...material, storagePath: `${ids.lessonA}/${randomUUID()}.txt` },
        }),
      ).rejects.toMatchObject({ code: "CONFLICT" });
    });
    it("records a failed material when the actual upload size differs from the reserved metadata", async () => {
      const bytes = new TextEncoder().encode("Actual uploaded text");
      const upload = await createMaterialUpload(teacher, {
        lessonId: ids.lessonA,
        mimeType: "text/plain",
        sizeBytes: bytes.length + 1,
      });
      expect(
        (
          await teacher.supabase.storage
            .from("academy-materials")
            .uploadToSignedUrl(upload.path, upload.token, bytes, { contentType: "text/plain" })
        ).error,
      ).toBeNull();
      const job = await requestMaterialExtraction(teacher, upload.material.id);
      await runAiJob(job.id);
      const row = await teacher.supabase
        .from("academy_materials")
        .select("extraction_status,extraction_error,content_hash")
        .eq("id", upload.material.id)
        .single();
      expect(row.data).toMatchObject({
        extraction_status: "failed",
        extraction_error: "invalid_file",
        content_hash: null,
      });
    });
  },
);
