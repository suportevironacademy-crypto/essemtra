import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Json } from "@/integrations/supabase/types";
import type { GenerationSource } from "@/lib/academy/contracts";
import { assessmentResult } from "@/lib/assessments/repository.server";
import type { AiPolicyContext, AiScope } from "./contracts";
import { AiError } from "./errors";
import { assertDomainAccess, authorizeAiAction } from "./policy.server";
import { loadInternalAiConfig } from "./config.server";
import { enqueueAiJob } from "./jobs.server";
import type { AuthorizedAiJob } from "./jobs.server";
import { getLessonSources } from "./materials.server";
import { embedWithUsage } from "./usage.server";
import {
  contentIndexPayloadSchema,
  contentIndexPlanSchema,
  contentIndexRequestSchema,
  contentIndexSchema,
  searchHitSchema,
  searchLessonsSchema,
} from "./retrieval-contracts";
import type { SearchHit } from "./retrieval-contracts";

export function chunkSource(source: GenerationSource) {
  const result: { key: string; source: GenerationSource; text: string }[] = [];
  let start = 0;
  while (start < source.text.length) {
    let end = Math.min(start + 1200, source.text.length);
    if (end < source.text.length && /[\uD800-\uDBFF]/.test(source.text[end - 1]!)) end--;
    const paragraph = source.text.lastIndexOf("\n\n", end - 2);
    if (end < source.text.length && paragraph > start + 400) end = paragraph + 2;
    const text = source.text.slice(start, end);
    if (text.trim())
      result.push({
        key: createHash("sha256").update(`${source.id}:${start}:${text}`).digest("hex"),
        source,
        text,
      });
    if (end >= source.text.length) break;
    start = end - 200;
    if (/[\uDC00-\uDFFF]/.test(source.text[start]!)) start++;
  }
  return result;
}
export async function getActiveIndexSpec(ctx: AiPolicyContext, indexId: string) {
  if (!z.string().uuid().safeParse(indexId).success)
    throw new AiError("INVALID_INPUT", "Índice inválido.");
  const result = await ctx.supabase
    .from("ai_content_indexes")
    .select("*")
    .eq("id", indexId)
    .eq("active", true)
    .maybeSingle();
  if (result.error) assessmentResult(result);
  if (!result.data) throw new AiError("INDEX_NOT_READY", "O índice de busca não está disponível.");
  const index = contentIndexSchema.parse(result.data);
  await assertDomainAccess(ctx, { courseId: index.course_id, lessonIds: [] }, "read");
  return index;
}
export async function requestContentIndex(
  ctx: AiPolicyContext,
  input: z.input<typeof contentIndexRequestSchema>,
) {
  const parsed = contentIndexRequestSchema.safeParse(input);
  if (!parsed.success)
    throw new AiError("INVALID_INPUT", "Selecione um curso e a configuração atual dos embeddings.");
  const scope = { courseId: parsed.data.courseId, lessonIds: [] };
  await authorizeAiAction(ctx, "index_content", scope);
  const config = (await loadInternalAiConfig(parsed.data.embeddingConfigVersion)).document;
  if (!config.embeddings.dimension || config.embeddings.dimension > 16000)
    throw new AiError("MODEL_UNSUPPORTED", "A dimensão selecionada não é compatível com o índice.");
  const fingerprint = z.string().parse(
    assessmentResult(
      await supabaseAdmin.rpc("ai_course_fingerprint", {
        p_actor: ctx.actor.userId,
        p_course: input.courseId,
      }),
    ),
  );
  return enqueueAiJob(ctx, {
    operation: "index_content",
    scope,
    payload: { ...parsed.data, fingerprint },
    idempotencyKey: `index:${input.courseId}:${config.version}:${fingerprint}`,
  });
}
export async function getContentIndexStatus(ctx: AiPolicyContext, courseId: string) {
  if (!z.string().uuid().safeParse(courseId).success)
    throw new AiError("INVALID_INPUT", "Selecione um curso.");
  const scope = { courseId, lessonIds: [] };
  await assertDomainAccess(ctx, scope, "teach");
  const config = (await loadInternalAiConfig()).document;
  const rows = assessmentResult(
    await ctx.supabase
      .from("ai_content_indexes")
      .select("id,job_id,model,dimension,status,active,created_at")
      .eq("course_id", courseId)
      .order("created_at", { ascending: false })
      .limit(5),
  );
  await assertDomainAccess(ctx, scope, "teach");
  return {
    configVersion: config.version,
    indexes: rows.map((row) => ({
      id: row.id,
      jobId: row.job_id,
      model: row.model,
      dimension: row.dimension,
      status: row.status,
      active: row.active,
      createdAt: row.created_at,
    })),
  };
}
const manifestSchema = z
  .object({
    index: contentIndexSchema,
    plan: contentIndexPlanSchema,
    completed: z.array(z.string()),
  })
  .strict();
async function indexManifest(ctx: AiPolicyContext, jobId: string) {
  const result = await supabaseAdmin.rpc("ai_index_manifest", {
    p_actor: ctx.actor.userId,
    p_job: jobId,
  });
  if (result.error) assessmentResult(result);
  return result.data === null ? null : manifestSchema.parse(result.data);
}
async function courseSources(ctx: AiPolicyContext, courseId: string) {
  await assertDomainAccess(ctx, { courseId, lessonIds: [] }, "teach");
  const sources: GenerationSource[] = [];
  let cursor: string | null = null,
    lessons = 0;
  do {
    let query = ctx.supabase
      .from("academy_lessons")
      .select("id")
      .eq("course_id", courseId)
      .eq("status", "published")
      .order("id")
      .limit(60);
    if (cursor) query = query.gt("id", cursor);
    const rows = assessmentResult(await query);
    if (!rows.length) break;
    lessons += rows.length;
    if (lessons > 2000)
      throw new AiError("LIMIT_REACHED", "Este curso excede o limite de uma indexação.");
    sources.push(
      ...(await getLessonSources(ctx, { courseId, lessonIds: rows.map((row) => row.id) })),
    );
    if (sources.length > 1000)
      throw new AiError("LIMIT_REACHED", "Este curso excede o limite de fontes desta indexação.");
    cursor = rows.length === 60 ? rows.at(-1)!.id : null;
  } while (cursor);
  return sources;
}
export async function indexAuthorizedContent({
  job,
  ctx,
  payload,
  executionToken,
}: AuthorizedAiJob): Promise<{ resultRef: string }> {
  const request = contentIndexPayloadSchema.parse(payload);
  if (
    request.courseId !== job.scope.courseId ||
    request.embeddingConfigVersion !== job.configVersion
  )
    throw new AiError("INVALID_INPUT", "O contexto da indexação não corresponde à tarefa.");
  await authorizeAiAction(ctx, "index_content", job.scope);
  let stored = await indexManifest(ctx, job.id);
  if (!stored) {
    const sources = await courseSources(ctx, request.courseId);
    if (!sources.length)
      throw new AiError(
        "INSUFFICIENT_CONTENT",
        "Cadastre conteúdo oficial nas aulas publicadas antes de indexar.",
      );
    const chunks = sources.flatMap((source) =>
      chunkSource(source).map((chunk) => ({
        key: chunk.key,
        sourceId: source.id,
        text: chunk.text,
      })),
    );
    const plan = contentIndexPlanSchema.parse({ sources, chunks });
    stored = manifestSchema.parse(
      assessmentResult(
        await supabaseAdmin.rpc("ai_prepare_content_index", {
          p_actor: ctx.actor.userId,
          p_job: job.id,
          p_fingerprint: request.fingerprint,
          p_plan: plan as Json,
        }),
      ),
    );
  }
  if (stored.index.status === "ready") return { resultRef: `index:${stored.index.id}` };
  const completed = new Set(stored.completed);
  for (const chunk of stored.plan.chunks) {
    if (completed.has(chunk.key)) continue;
    const source = stored.plan.sources.find((item) => item.id === chunk.sourceId)!;
    const current = await getAuthorizedSources(ctx, [source.id]);
    if (!current.some((item) => item.id === source.id && item.contentHash === source.contentHash))
      throw new AiError(
        "CONFLICT",
        "Uma fonte mudou durante a indexação. Solicite uma nova versão.",
      );
    const vectors = await embedWithUsage(ctx, {
      requestId: `${job.id}:${job.attemptCount}:${chunk.key}`,
      operation: "index_content",
      scope: { courseId: request.courseId, lessonIds: [source.lessonId] },
      configVersion: job.configVersion,
      texts: [chunk.text],
    });
    const saved = await supabaseAdmin.rpc("ai_save_content_chunk", {
      p_actor: ctx.actor.userId,
      p_job: job.id,
      p_key: chunk.key,
      p_vector: JSON.stringify(vectors.vectors[0]),
      p_token: executionToken,
    });
    if (saved.error) assessmentResult(saved);
    completed.add(chunk.key);
    const progress = await supabaseAdmin.rpc("ai_index_progress", {
      p_actor: ctx.actor.userId,
      p_job: job.id,
      p_token: executionToken,
      p_progress: Math.min(99, 10 + Math.floor((completed.size * 85) / stored.plan.chunks.length)),
    });
    if (progress.error) assessmentResult(progress);
  }
  await authorizeAiAction(ctx, "index_content", job.scope);
  await loadInternalAiConfig(job.configVersion);
  const id = z
    .string()
    .uuid()
    .parse(
      assessmentResult(
        await supabaseAdmin.rpc("ai_activate_content_index", {
          p_actor: ctx.actor.userId,
          p_job: job.id,
          p_token: executionToken,
        }),
      ),
    );
  return { resultRef: `index:${id}` };
}
export async function getAuthorizedSources(
  ctx: AiPolicyContext,
  sourceIds: string[],
): Promise<GenerationSource[]> {
  const parsed = z.array(z.string().min(1).max(200)).max(40).safeParse(sourceIds);
  if (!parsed.success) throw new AiError("INVALID_INPUT", "Selecione até 40 referências válidas.");
  if (!sourceIds.length) return [];
  const wanted = new Set(sourceIds),
    lessonIds = new Set<string>(),
    materialIds: string[] = [];
  for (const id of wanted) {
    const parts = id.split(":");
    if (parts[0] === "lesson" && z.string().uuid().safeParse(parts[1]).success)
      lessonIds.add(parts[1]!);
    else if (parts[0] === "material" && z.string().uuid().safeParse(parts[1]).success)
      materialIds.push(id);
    else throw new AiError("INVALID_INPUT", "Referência de fonte inválida.");
  }
  if (materialIds.length) {
    // Derive scope from IDs before any privileged source text is loaded.
    const rows = assessmentResult(
      await ctx.supabase.from("ai_material_sources").select("lesson_id").in("id", materialIds),
    );
    rows.forEach((row) => lessonIds.add(row.lesson_id));
  }
  if (!lessonIds.size) return [];
  const scope: AiScope = { lessonIds: [...lessonIds] };
  await assertDomainAccess(ctx, scope, "read");
  const sources = await getLessonSources(ctx, scope);
  return sources.filter((source) => wanted.has(source.id));
}
export async function searchLessons(
  ctx: AiPolicyContext,
  input: z.input<typeof searchLessonsSchema>,
): Promise<SearchHit[]> {
  return searchContent(ctx, input, "search_lessons");
}
export async function searchMaterials(
  ctx: AiPolicyContext,
  input: z.input<typeof searchLessonsSchema>,
): Promise<SearchHit[]> {
  return searchContent(ctx, input, "search_materials");
}
async function searchContent(
  ctx: AiPolicyContext,
  input: z.input<typeof searchLessonsSchema>,
  operation: "search_lessons" | "search_materials",
): Promise<SearchHit[]> {
  const parsed = searchLessonsSchema.safeParse(input);
  if (!parsed.success)
    throw new AiError("INVALID_INPUT", "Informe uma pergunta e um limite entre 1 e 20.");
  const query = parsed.data,
    scope: AiScope = { ...(query.courseId ? { courseId: query.courseId } : {}), lessonIds: [] };
  await authorizeAiAction(ctx, operation, scope);
  const config = (await loadInternalAiConfig()).document;
  const result = await supabaseAdmin.rpc("ai_authorized_content_indexes", {
      p_actor: ctx.actor.userId,
      ...(query.courseId ? { p_course: query.courseId } : {}),
      p_limit: 101,
    }),
    indexes = z.array(contentIndexSchema).parse(assessmentResult(result));
  if (indexes.length > 100)
    throw new AiError("LIMIT_REACHED", "Selecione um curso para restringir esta busca.");
  if (!indexes.length)
    throw new AiError(
      "INDEX_NOT_READY",
      "Nenhum índice semântico autorizado está pronto. Solicite a indexação ao professor.",
    );
  const groups = new Map<string, typeof indexes>();
  for (const index of indexes) {
    await assertDomainAccess(ctx, { courseId: index.course_id, lessonIds: [] }, "read");
    const key = `${index.provider}:${index.model}:${index.dimension}`;
    groups.set(key, [...(groups.get(key) ?? []), index]);
  }
  const hits: SearchHit[] = [],
    requestId = randomUUID();
  for (const group of groups.values()) {
    const sample = group[0]!;
    const embedded = await embedWithUsage(ctx, {
      requestId: `${requestId}:${sample.id}`,
      operation,
      scope,
      configVersion: config.version,
      texts: [query.query],
      contentIndexId: sample.id,
    });
    for (const index of group) {
      await getActiveIndexSpec(ctx, index.id);
      const args = {
        p_index: index.id,
        p_vector: JSON.stringify(embedded.vectors[0]),
        p_limit: query.limit,
      };
      const found =
        ctx.execution.mode === "worker"
          ? await supabaseAdmin.rpc(
              operation === "search_materials"
                ? "ai_search_material_content_worker"
                : "ai_search_content_worker",
              { ...args, p_actor: ctx.actor.userId },
            )
          : await ctx.supabase.rpc(
              operation === "search_materials" ? "ai_search_material_content" : "ai_search_content",
              args,
            );
      const candidates = z.array(searchHitSchema).parse(assessmentResult(found));
      const sources = await getAuthorizedSources(ctx, [
        ...new Set(candidates.flatMap((hit) => hit.sourceIds)),
      ]);
      const allowed = new Set(sources.map((source) => source.id));
      hits.push(...candidates.filter((hit) => hit.sourceIds.every((id) => allowed.has(id))));
      await getActiveIndexSpec(ctx, index.id);
    }
  }
  await authorizeAiAction(ctx, operation, scope);
  await loadInternalAiConfig(config.version);
  return [
    ...new Map(hits.sort((a, b) => b.score - a.score).map((hit) => [hit.lessonId, hit])).values(),
  ].slice(0, query.limit);
}
