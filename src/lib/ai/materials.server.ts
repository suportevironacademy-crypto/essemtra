import { createHash } from "node:crypto";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Json } from "@/integrations/supabase/types";
import {
  generationSourceSchema,
  materialSchema,
  materialUploadSchema,
} from "@/lib/academy/contracts";
import type { GenerationSource, MaterialRecord } from "@/lib/academy/contracts";
import { getLesson } from "@/lib/academy/catalog.server";
import { assessmentResult } from "@/lib/assessments/repository.server";
import type { AiPolicyContext, AiScope } from "./contracts";
import { AiError } from "./errors";
import { assertDomainAccess, authorizeAiAction } from "./policy.server";
import { enqueueAiJob } from "./jobs.server";
import type { AuthorizedAiJob } from "./jobs.server";
import { lessonTextSource } from "./sources.server";

const bucket = "academy-materials",
  maxBytes = 20 * 1024 * 1024,
  maxCharacters = 1000000;
export const materialExtractionPayloadSchema = z
  .object({ materialId: z.string().uuid(), revision: z.number().int().positive() })
  .strict();
type ExtractionError =
  | "no_text"
  | "password_required"
  | "invalid_file"
  | "too_many_pages"
  | "too_large"
  | "text_limit"
  | "missing_file"
  | "timed_out";
type Extraction = {
  status: "ready" | "needs_content" | "failed";
  pages: { page: number; text: string }[];
  error: ExtractionError | null;
};
const failed = (error: ExtractionError): Extraction => ({
  status: ["no_text", "password_required"].includes(error) ? "needs_content" : "failed",
  pages: [],
  error,
});
const hash = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");
function record(row: Record<string, unknown>): MaterialRecord {
  return materialSchema.parse({
    id: row["id"],
    lessonId: row["lesson_id"],
    lessonVersion: row["lesson_version"],
    storagePath: row["storage_path"],
    mimeType: row["mime_type"],
    sizeBytes: row["size_bytes"],
    contentHash: row["content_hash"],
    extractionStatus: row["extraction_status"],
  });
}
async function authorized(ctx: AiPolicyContext, materialId: string, teach = false) {
  if (!z.string().uuid().safeParse(materialId).success)
    throw new AiError("INVALID_INPUT", "Material inválido.");
  const raw = assessmentResult(
    await supabaseAdmin.rpc("academy_material_authorized", {
      p_actor: ctx.actor.userId,
      p_id: materialId,
      p_teach: teach,
    }),
  );
  const row = z
    .object({
      id: z.string().uuid(),
      lesson_id: z.string().uuid(),
      lesson_version: z.number().int(),
      storage_path: z.string().nullable(),
      mime_type: z.string(),
      size_bytes: z.number(),
      content_hash: z.string().nullable(),
      extraction_status: z.string(),
      revision: z.number().int().positive(),
    })
    .passthrough()
    .parse(raw);
  const lesson = await getLesson(ctx, row.lesson_id);
  const scope: AiScope = {
    courseId: lesson.courseId,
    ...(lesson.classId ? { classId: lesson.classId } : {}),
    lessonIds: [lesson.id],
  };
  await assertDomainAccess(ctx, scope, teach ? "teach" : "read");
  return { row, scope };
}
export async function createMaterialUpload(
  ctx: AiPolicyContext,
  input: z.input<typeof materialUploadSchema>,
) {
  if (ctx.execution.mode !== "session")
    throw new AiError("FORBIDDEN", "Envie materiais na sua sessão autenticada.");
  const parsed = materialUploadSchema.safeParse(input);
  if (!parsed.success) throw new AiError("INVALID_INPUT", "Use PDF ou texto UTF-8 de até 20 MiB.");
  const data = parsed.data;
  await assertDomainAccess(ctx, { lessonIds: [data.lessonId] }, "teach");
  const material = record(
    assessmentResult(
      await supabaseAdmin.rpc("academy_material_upload", {
        p_actor: ctx.actor.userId,
        p_lesson: data.lessonId,
        p_mime: data.mimeType,
        p_size: data.sizeBytes,
      }),
    ) as unknown as Record<string, unknown>,
  );
  const signed = await supabaseAdmin.storage
    .from(bucket)
    .createSignedUploadUrl(material.storagePath!, { upsert: false });
  if (signed.error || !signed.data)
    throw new AiError("PROVIDER_UNAVAILABLE", "Não foi possível preparar o envio privado.");
  await assertDomainAccess(ctx, { lessonIds: [data.lessonId] }, "teach");
  return {
    material,
    path: signed.data.path,
    token: signed.data.token,
    signedUrl: signed.data.signedUrl,
  };
}
export async function getMaterialDownload(ctx: AiPolicyContext, materialId: string) {
  const { row, scope } = await authorized(ctx, materialId);
  if (!row.storage_path)
    throw new AiError("CONTENT_NOT_READY", "Este material ainda não possui arquivo.");
  const signed = await supabaseAdmin.storage.from(bucket).createSignedUrl(row.storage_path, 60);
  if (signed.error || !signed.data)
    throw new AiError("CONTENT_NOT_READY", "O arquivo ainda não está disponível.");
  await assertDomainAccess(ctx, scope, "read");
  await authorized(ctx, materialId);
  return { url: signed.data.signedUrl, expiresIn: 60 };
}
export async function removeMaterial(ctx: AiPolicyContext, materialId: string): Promise<void> {
  if (ctx.execution.mode !== "session")
    throw new AiError("FORBIDDEN", "Remova materiais na sua sessão autenticada.");
  await authorized(ctx, materialId, true);
  const result = await supabaseAdmin.rpc("academy_material_remove", {
    p_actor: ctx.actor.userId,
    p_id: materialId,
  });
  if (result.error) assessmentResult(result);
}
export async function getMaterialStatus(ctx: AiPolicyContext, materialId: string) {
  const { row } = await authorized(ctx, materialId);
  return {
    material: record(row),
    error: z
      .string()
      .nullable()
      .parse(row["extraction_error"] ?? null),
  };
}
export async function requestMaterialExtraction(ctx: AiPolicyContext, materialId: string) {
  const { row, scope } = await authorized(ctx, materialId, true);
  if (!row.storage_path)
    throw new AiError(
      "CONTENT_NOT_READY",
      "Envie o arquivo privado antes de solicitar a extração.",
    );
  return enqueueAiJob(ctx, {
    operation: "extract_material",
    scope,
    payload: { materialId, revision: row.revision },
    idempotencyKey: `extract:${materialId}:${row.revision}`,
  });
}
export async function parseMaterialBytes(bytes: Uint8Array, mimeType: string): Promise<Extraction> {
  if (bytes.byteLength > maxBytes) return failed("too_large");
  if (!bytes.byteLength) return failed("no_text");
  if (mimeType === "text/plain") {
    try {
      const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      if (text.includes("\u0000")) return failed("invalid_file");
      if (!text.trim()) return failed("no_text");
      if (text.length > 300000) return failed("text_limit");
      return { status: "ready", pages: [{ page: 1, text }], error: null };
    } catch {
      return failed("invalid_file");
    }
  }
  if (mimeType !== "application/pdf")
    throw new AiError("INVALID_INPUT", "Tipo de arquivo não suportado.");
  if (!new TextDecoder().decode(bytes.subarray(0, 1024)).includes("%PDF-"))
    return failed("invalid_file");
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({
    data: Uint8Array.from(bytes),
    useSystemFonts: true,
    disableFontFace: true,
    stopAtErrors: true,
    enableXfa: false,
    useWasm: false,
    verbosity: 0,
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      (async (): Promise<Extraction> => {
        const document = await task.promise;
        if (document.numPages > 200) return failed("too_many_pages");
        const pages: Extraction["pages"] = [];
        let characters = 0;
        for (let page = 1; page <= document.numPages; page++) {
          const pdfPage = await document.getPage(page),
            content = await pdfPage.getTextContent();
          const text = content.items
            .map((item) => ("str" in item ? item.str + (item.hasEOL ? "\n" : " ") : ""))
            .join("")
            .trim();
          pdfPage.cleanup();
          characters += text.length;
          if (text.length > 300000 || characters > maxCharacters) return failed("text_limit");
          if (text.trim()) pages.push({ page, text });
        }
        return pages.length ? { status: "ready", pages, error: null } : failed("no_text");
      })(),
      new Promise<Extraction>((resolve) => {
        timer = setTimeout(() => {
          resolve(failed("timed_out"));
          void task.destroy().catch(() => {});
        }, 30000);
      }),
    ]);
  } catch (error) {
    return failed(
      error instanceof Error && error.name === "PasswordException"
        ? "password_required"
        : "invalid_file",
    );
  } finally {
    if (timer) clearTimeout(timer);
    await task.destroy().catch(() => {});
  }
}
export async function extractMaterial({
  job,
  ctx,
  payload,
  executionToken,
}: AuthorizedAiJob): Promise<{ resultRef: string }> {
  const input = materialExtractionPayloadSchema.parse(payload),
    { row, scope } = await authorized(ctx, input.materialId, true);
  if (
    scope.courseId !== job.scope.courseId ||
    JSON.stringify(scope.lessonIds) !== JSON.stringify(job.scope.lessonIds) ||
    row.revision !== input.revision
  )
    throw new AiError("CONFLICT", "O material mudou desde a solicitação.");
  await authorizeAiAction(ctx, "extract_material", scope);
  if (row.extraction_status === "ready") return { resultRef: `material:${row.id}` };
  const processing = await supabaseAdmin.rpc("academy_material_extract_state", {
    p_actor: ctx.actor.userId,
    p_job: job.id,
    p_material: row.id,
    p_revision: input.revision,
    p_token: executionToken,
  });
  if (processing.error) assessmentResult(processing);
  const info = row.storage_path
    ? await supabaseAdmin.storage.from(bucket).info(row.storage_path)
    : null;
  const markFailure = async (error: ExtractionError) => {
    const result = await supabaseAdmin.rpc("academy_material_extract_state", {
      p_actor: ctx.actor.userId,
      p_job: job.id,
      p_material: row.id,
      p_revision: input.revision,
      p_token: executionToken,
      p_error: error,
    });
    if (result.error) assessmentResult(result);
  };
  if (!info?.data || info.error) {
    await markFailure("missing_file");
    throw new AiError("CONTENT_NOT_READY", "O arquivo ainda não foi enviado.");
  }
  if (info.data.size !== row.size_bytes || info.data.size > maxBytes) {
    await markFailure("invalid_file");
    return { resultRef: `material:${row.id}` };
  }
  const downloaded = await supabaseAdmin.storage.from(bucket).download(row.storage_path!);
  if (downloaded.error || !downloaded.data)
    throw new AiError("PROVIDER_UNAVAILABLE", "Não foi possível ler o arquivo privado.");
  const bytes = new Uint8Array(await downloaded.data.arrayBuffer());
  const result =
    bytes.length !== row.size_bytes
      ? failed("invalid_file")
      : await parseMaterialBytes(bytes, row.mime_type);
  await authorized(ctx, row.id, true);
  await authorizeAiAction(ctx, "extract_material", scope);
  const committed = await supabaseAdmin.rpc("academy_material_extract_state", {
    p_actor: ctx.actor.userId,
    p_job: job.id,
    p_material: row.id,
    p_revision: input.revision,
    p_token: executionToken,
    p_hash: hash(bytes),
    p_pages: result.pages as Json,
    p_error: result.error!,
  });
  if (committed.error) assessmentResult(committed);
  return { resultRef: `material:${row.id}` };
}
export async function getLessonSources(
  ctx: AiPolicyContext,
  scope: AiScope,
): Promise<GenerationSource[]> {
  await assertDomainAccess(ctx, scope, "read");
  const lessons = await Promise.all(scope.lessonIds.map((id) => getLesson(ctx, id)));
  const sources = lessons.flatMap((lesson) =>
    [
      lessonTextSource(lesson.id, lesson.version, "body", lesson.body),
      lessonTextSource(lesson.id, lesson.version, "transcript", lesson.transcript),
    ].filter((value): value is GenerationSource => value !== null),
  );
  if (scope.lessonIds.length) {
    const materialResult = await ctx.supabase
      .from("academy_materials")
      .select("id,lesson_id,lesson_version", { count: "exact" })
      .in("lesson_id", scope.lessonIds)
      .eq("extraction_status", "ready")
      .is("removed_at", null)
      .not("storage_path", "is", null)
      .limit(1000);
    const materials = assessmentResult(materialResult);
    if ((materialResult.count ?? 0) > 1000)
      throw new AiError("LIMIT_REACHED", "Selecione menos materiais.");
    const ids = materials
      .filter((m) => lessons.some((l) => l.id === m.lesson_id && l.version === m.lesson_version))
      .map((m) => m.id);
    if (ids.length) {
      const sourceResult = await ctx.supabase
        .from("ai_material_sources")
        .select("*", { count: "exact" })
        .in("material_id", ids)
        .order("material_id")
        .order("page")
        .limit(1000);
      const rows = assessmentResult(sourceResult);
      if ((sourceResult.count ?? 0) > 1000)
        throw new AiError("LIMIT_REACHED", "Selecione menos páginas para esta operação.");
      for (const row of rows)
        sources.push(
          generationSourceSchema.parse({
            id: row.id,
            lessonId: row.lesson_id,
            lessonVersion: row.lesson_version,
            materialId: row.material_id,
            page: row.page,
            text: row.text,
            contentHash: row.content_hash,
          }),
        );
    }
  }
  await assertDomainAccess(ctx, scope, "read");
  if (sources.length > 1000)
    throw new AiError("LIMIT_REACHED", "Selecione menos aulas ou páginas.");
  // Re-read mutable membership/version/removal state before releasing text.
  const currentLessons = await Promise.all(lessons.map((lesson) => getLesson(ctx, lesson.id)));
  if (currentLessons.some((lesson, index) => lesson.version !== lessons[index]!.version))
    throw new AiError("CONFLICT", "O conteúdo das aulas mudou. Refaça a consulta.");
  const materialIds = [
    ...new Set(sources.flatMap((source) => (source.materialId ? [source.materialId] : []))),
  ];
  if (!materialIds.length) return sources;
  const remaining = assessmentResult(
    await ctx.supabase
      .from("academy_materials")
      .select("id")
      .in("id", materialIds)
      .is("removed_at", null)
      .eq("extraction_status", "ready"),
  );
  const allowed = new Set(remaining.map((material) => material.id));
  return sources.filter((source) => !source.materialId || allowed.has(source.materialId));
}
