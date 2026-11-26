import { createHash } from "node:crypto";
import { z } from "zod";
import type { AiPolicyContext } from "@/lib/ai/contracts";
import type { Database } from "@/integrations/supabase/types";
import { AiError } from "@/lib/ai/errors";
import { assertDomainAccess } from "@/lib/ai/policy.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { legacyCatalogQuerySchema } from "./legacy-catalog-contracts";
import type {
  LegacyCatalogItem,
  LegacyCatalogQuery,
  LegacyRecord,
  LegacyRoom,
} from "./legacy-catalog-contracts";
type RecordRow = Database["public"]["Tables"]["academy_records"]["Row"];
const text = z.string().max(300000).optional();
const recordData = z
  .object({
    courseId: z.string().uuid().optional(),
    lang: z.string().max(100).optional(),
    level: z.string().max(100).optional(),
    description: text,
    desc: text,
    body: text,
    content: text,
    transcript: text,
    videoUrl: z.string().max(2000).optional(),
    url: z.string().max(2000).optional(),
    fileUrl: z.string().max(2000).optional(),
  })
  .strip();
const version = (value: unknown) =>
  `legacy:${createHash("sha256").update(JSON.stringify(value)).digest("hex")}`;
const safeUrl = (value: string | undefined | null) => {
  try {
    const parsed = new URL(value ?? "");
    return parsed.protocol === "https:" && !parsed.username && !parsed.password
      ? parsed.href
      : null;
  } catch {
    return null;
  }
};
function checked<T>(result: { data: T; error: unknown }): NonNullable<T> {
  if (result.error)
    throw new AiError("PROVIDER_UNAVAILABLE", "Não foi possível consultar o acervo anterior.");
  if (result.data == null)
    throw new AiError("NOT_FOUND", "Registro do acervo não encontrado ou sem acesso.");
  return result.data as NonNullable<T>;
}
async function authorize(ctx: AiPolicyContext) {
  // The adapter honors the existing account-bound RLS. Never hand a service
  // client's unfiltered legacy rows to an AI worker or infer an enrollment.
  if (ctx.execution.mode !== "session")
    throw new AiError("FORBIDDEN", "Consulte o acervo na sua sessão autenticada.");
  await assertDomainAccess(ctx, { lessonIds: [] }, "read");
}
function adapt(row: RecordRow): LegacyRecord {
  const parsed = recordData.safeParse(row.data),
    data = parsed.success ? parsed.data : {};
  const videoUrl = safeUrl(data.videoUrl),
    url = safeUrl(data.fileUrl ?? data.url);
  const body = data.body ?? data.content ?? null,
    transcript = data.transcript ?? null;
  const kind = z.enum(["courses", "lessons", "materials", "plans", "certificates"]).parse(row.kind);
  const needsRegularization =
    !parsed.success ||
    !!(data.videoUrl && !videoUrl) ||
    !!((data.fileUrl || data.url) && !url) ||
    (["lessons", "materials", "certificates"].includes(kind) &&
      (!data.courseId || !(body?.trim() || transcript?.trim() || videoUrl || url)));
  const result = {
    id: row.id,
    kind,
    title: row.title,
    courseId: row.course_id,
    language: data.lang ?? null,
    level: data.level ?? null,
    description: data.description ?? data.desc ?? null,
    body,
    transcript,
    videoUrl,
    url,
    published: row.published,
    completedAt: null,
    needsRegularization,
  };
  return { ...result, version: version({ ...result, updatedAt: row.updated_at }) };
}
export async function getLegacyCatalog(
  ctx: AiPolicyContext,
  input: LegacyCatalogQuery,
): Promise<{ items: LegacyCatalogItem[]; nextCursor: string | null }> {
  await authorize(ctx);
  const parsed = legacyCatalogQuerySchema.safeParse(input);
  if (!parsed.success) throw new AiError("INVALID_INPUT", "Filtro do acervo inválido.");
  const query = parsed.data;
  if (query.cursor && query.kind !== "rooms" && !z.string().uuid().safeParse(query.cursor).success)
    throw new AiError("INVALID_INPUT", "Página do acervo inválida.");
  let items: LegacyCatalogItem[];
  if (query.kind === "rooms") {
    let request = ctx.supabase
      .from("rooms")
      .select("id,theme,descr,course_id,updated_at")
      .order("id")
      .limit(query.limit + 1);
    if (query.cursor) request = request.gt("id", query.cursor);
    if (query.courseId) request = request.eq("course_id", query.courseId);
    items = checked(await request).map((row) => ({
      id: row.id,
      title: row.theme || "Sala do acervo",
      description: row.descr,
      courseId: row.course_id,
      version: version(row),
      kind: "rooms",
      completedAt: null,
      needsRegularization: row.course_id === null,
    }));
  } else if (query.kind === "enrollments") {
    let request = ctx.supabase
      .from("academy_enrollments")
      .select("id,course_id,status,created_at")
      .order("id")
      .limit(query.limit + 1);
    if (query.cursor) request = request.gt("id", query.cursor);
    if (query.courseId) request = request.eq("course_id", query.courseId);
    const enrollments = checked(await request);
    const courses = enrollments.length
      ? checked(
          await ctx.supabase
            .from("academy_records")
            .select("id,title")
            .in(
              "id",
              enrollments.map((row) => row.course_id),
            ),
        )
      : [];
    items = enrollments.map((row) => ({
      id: row.id,
      kind: "enrollments",
      title: courses.find((course) => course.id === row.course_id)?.title ?? "Matrícula do acervo",
      courseId: row.course_id,
      description:
        row.status === "active"
          ? "Matrícula ativa"
          : row.status === "paused"
            ? "Matrícula pausada"
            : "Matrícula concluída",
      completedAt: null,
      needsRegularization: false,
      version: version(row),
    }));
  } else if (query.kind === "progress") {
    let request = ctx.supabase
      .from("academy_progress")
      .select("lesson_id,completed_at")
      .eq("user_id", ctx.actor.userId)
      .order("lesson_id")
      .limit(query.limit + 1);
    if (query.cursor) request = request.gt("lesson_id", query.cursor);
    const progress = checked(await request);
    const records = progress.length
      ? checked(
          await ctx.supabase
            .from("academy_records")
            .select("id,title,course_id")
            .in(
              "id",
              progress.map((row) => row.lesson_id),
            ),
        )
      : [];
    items = progress.map((row) => {
      const record = records.find((value) => value.id === row.lesson_id);
      return {
        id: row.lesson_id,
        title: record?.title ?? "Conclusão registrada no acervo",
        courseId: record?.course_id ?? null,
        description: "Conclusão histórica; a disponibilidade atual da aula é verificada ao abrir.",
        kind: "progress",
        version: version(row),
        completedAt: row.completed_at,
        needsRegularization: !record,
      };
    });
  } else {
    let request = ctx.supabase
      .from("academy_records")
      .select("*")
      .eq("kind", query.kind)
      .order("id")
      .limit(query.limit + 1);
    if (query.cursor) request = request.gt("id", query.cursor);
    if (query.courseId)
      request =
        query.kind === "courses"
          ? request.eq("id", query.courseId)
          : request.eq("course_id", query.courseId);
    items = checked(await request)
      .map(adapt)
      .map(
        ({
          id,
          title,
          kind,
          version,
          description,
          needsRegularization,
          courseId,
          completedAt,
        }) => ({
          id,
          title,
          kind,
          version,
          description,
          needsRegularization,
          courseId,
          completedAt,
        }),
      );
  }
  await authorize(ctx);
  const page = items.slice(0, query.limit);
  return { items: page, nextCursor: items.length > page.length ? page.at(-1)!.id : null };
}
export async function getLegacyRecord(ctx: AiPolicyContext, id: string): Promise<LegacyRecord> {
  await authorize(ctx);
  if (!z.string().uuid().safeParse(id).success)
    throw new AiError("INVALID_INPUT", "Registro inválido.");
  const row = checked(
    await ctx.supabase
      .from("academy_records")
      .select("*")
      .eq("id", id)
      .in("kind", ["courses", "lessons", "materials", "plans", "certificates"])
      .maybeSingle(),
  );
  const record = adapt(row);
  if (record.kind === "lessons") {
    const progress = checked(
      await ctx.supabase
        .from("academy_progress")
        .select("completed_at")
        .eq("lesson_id", id)
        .eq("user_id", ctx.actor.userId),
    );
    record.completedAt = progress[0]?.completed_at ?? null;
  }
  await authorize(ctx);
  const current = checked(
    await ctx.supabase.from("academy_records").select("id,updated_at").eq("id", id).maybeSingle(),
  );
  if (current.updated_at !== row.updated_at)
    throw new AiError("CONFLICT", "Este conteúdo mudou. Recarregue o acervo.");
  return record;
}
export async function getLegacyRoom(ctx: AiPolicyContext, id: string): Promise<LegacyRoom> {
  await authorize(ctx);
  if (!id || id.length > 100) throw new AiError("INVALID_INPUT", "Sala inválida.");
  const row = checked(await ctx.supabase.from("rooms").select("*").eq("id", id).maybeSingle());
  // Meeting links remain protected by the original booking/teacher RLS.
  const [meeting, sessions] = await Promise.all([
    ctx.supabase.from("academy_meetings").select("url").eq("room_id", id).limit(1),
    ctx.supabase
      .from("academy_live_sessions")
      .select("transcript,recording_status")
      .eq("room_id", id)
      .limit(1),
  ]);
  const meetingRow = checked(meeting)[0],
    session = checked(sessions)[0];
  await authorize(ctx);
  checked(await ctx.supabase.from("rooms").select("id").eq("id", id).maybeSingle());
  return {
    id: row.id,
    kind: "rooms",
    title: row.theme || "Sala do acervo",
    description: row.descr,
    courseId: row.course_id,
    lessonId: row.lesson_id,
    language: row.lang,
    level: row.level,
    teacher: row.prof,
    dateLabel: row.date_label,
    time: row.time,
    live: row.live ?? false,
    closed: row.closed,
    completedAt: null,
    meetingUrl: safeUrl(meetingRow?.url),
    transcript: session?.transcript ?? null,
    recordingStatus: session?.recording_status ?? null,
    needsRegularization: row.course_id === null || !!(meetingRow?.url && !safeUrl(meetingRow.url)),
    version: version({ id: row.id, updatedAt: row.updated_at }),
  };
}
export async function getLegacyRecording(ctx: AiPolicyContext, roomId: string) {
  await authorize(ctx);
  if (!roomId || roomId.length > 100) throw new AiError("INVALID_INPUT", "Sala inválida.");
  const session = checked(
    await ctx.supabase
      .from("academy_live_sessions")
      .select("id,recording_bucket,storage_path")
      .eq("room_id", roomId)
      .eq("recording_status", "ready")
      .eq("status", "recording_ready")
      .maybeSingle(),
  );
  const signed = await supabaseAdmin.storage
    .from(session.recording_bucket)
    .createSignedUrl(session.storage_path, 60);
  if (signed.error || !signed.data)
    throw new AiError("CONTENT_NOT_READY", "A gravação ainda não está disponível.");
  await authorize(ctx);
  const current = checked(
    await ctx.supabase
      .from("academy_live_sessions")
      .select("id")
      .eq("id", session.id)
      .eq("recording_status", "ready")
      .eq("status", "recording_ready")
      .eq("storage_path", session.storage_path)
      .eq("recording_bucket", session.recording_bucket)
      .maybeSingle(),
  );
  if (current.id !== session.id) throw new AiError("NOT_FOUND", "Gravação não disponível.");
  return { url: signed.data.signedUrl, expiresIn: 60 };
}
