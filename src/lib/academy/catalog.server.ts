import { z } from "zod";
import type { Json } from "@/integrations/supabase/types";
import type { AiErrorCode, AiPolicyContext } from "@/lib/ai/contracts";
import { AiError } from "@/lib/ai/errors";
import { actorFromContext, assertDomainAccess } from "@/lib/ai/policy.server";
import {
  assignmentSchema,
  catalogCommandSchema,
  classSchema,
  courseSchema,
  enrollmentSchema,
  lessonSchema,
  materialSchema,
  moduleSchema,
  planSchema,
} from "./contracts";
import type {
  AcademyPerson,
  CatalogCommand,
  CatalogPage,
  CatalogRecord,
  CourseRosterPage,
  LessonDetails,
  LessonProgress,
} from "./contracts";

const querySchema = z
  .object({
    courseId: z.string().uuid().optional(),
    cursor: z.string().uuid().optional(),
    limit: z.number().int().min(1).max(100),
  })
  .strict();
const progressSchema = z.object({
  userId: z.string().uuid(),
  lessonId: z.string().uuid(),
  version: z.number().int().positive(),
  startedAt: z.string(),
  completedAt: z.string().nullable(),
});
const personSchema = z
  .object({
    userId: z.string().uuid(),
    displayName: z.string(),
    roles: z.array(z.enum(["aluno", "professor", "admin"])),
  })
  .strict();
const schemas = {
  course: courseSchema,
  module: moduleSchema,
  lesson: lessonSchema,
  material: materialSchema,
  class: classSchema,
  assignment: assignmentSchema,
  enrollment: enrollmentSchema,
  plan: planSchema,
};

function validate<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success)
    throw new AiError("INVALID_INPUT", "Confira os campos e selecione referências válidas.");
  return parsed.data;
}
export function camelRow(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new AiError("INVALID_OUTPUT", "O cadastro retornou dados inválidos.");
  return Object.fromEntries(
    Object.entries(value).map(([key, field]) => [
      key.replace(/_([a-z])/g, (_, char: string) => char.toUpperCase()),
      field,
    ]),
  );
}
function snakeRow(value: object): Json {
  return Object.fromEntries(
    Object.entries(value).map(([key, field]) => [
      key.replace(/[A-Z]/g, (char) => `_${char.toLowerCase()}`),
      field,
    ]),
  ) as Json;
}
function unwrap<T>(result: { data: T | null; error: { message: string } | null }): T {
  if (result.error) {
    const codes = ["UNAUTHORIZED", "FORBIDDEN", "CONFLICT", "NOT_FOUND", "INVALID_INPUT"] as const;
    const code: AiErrorCode =
      codes.find((code) => result.error!.message === code) ?? "PROVIDER_UNAVAILABLE";
    const message =
      code === "CONFLICT"
        ? "Este cadastro mudou em outra sessão. Recarregue antes de salvar."
        : code === "FORBIDDEN"
          ? "Você não tem permissão para esta operação."
          : "Não foi possível concluir a operação de cadastro.";
    throw new AiError(code, message);
  }
  if (result.data === null) throw new AiError("NOT_FOUND", "Cadastro não encontrado.");
  return result.data;
}

export async function getCatalog(
  ctx: AiPolicyContext,
  query: { courseId?: string; cursor?: string; limit: number },
): Promise<CatalogPage> {
  const input = validate(querySchema, query);
  const actor = await actorFromContext({ userId: ctx.actor.userId, supabase: ctx.supabase });
  if (input.courseId)
    await assertDomainAccess(ctx, { courseId: input.courseId, lessonIds: [] }, "read");
  const raw = unwrap(
    await ctx.supabase.rpc("academy_catalog_page", {
      p_actor: actor.userId,
      ...(input.courseId ? { p_course: input.courseId } : {}),
      ...(input.cursor ? { p_cursor: input.cursor } : {}),
      p_limit: input.limit,
    }),
  );
  const page = z.record(z.unknown()).parse(raw);
  const rows = <S extends z.ZodTypeAny>(key: string, schema: S): z.output<S>[] =>
    z
      .array(z.unknown())
      .parse(page[key])
      .map((row) => schema.parse(camelRow(row)));
  return {
    courses: rows("courses", courseSchema.strip()),
    modules: rows("modules", moduleSchema.strip()),
    lessons: rows("lessons", lessonSchema.strip()),
    classes: rows("classes", classSchema.strip()),
    assignments: rows("assignments", assignmentSchema.strip()),
    enrollments: rows("enrollments", enrollmentSchema.strip()),
    plans: rows("plans", planSchema.strip()),
    materials: rows("materials", materialSchema.strip()),
    progress: rows("progress", progressSchema),
    nextCursor: z.string().uuid().nullable().parse(page["nextCursor"]),
  };
}

export async function getLesson(ctx: AiPolicyContext, lessonId: string): Promise<LessonDetails> {
  validate(z.string().uuid(), lessonId);
  const scope = { lessonIds: [lessonId] };
  await assertDomainAccess(ctx, scope, "read");
  const row = unwrap(
    await ctx.supabase.from("academy_lessons").select("*").eq("id", lessonId).single(),
  );
  // Revalidate on both sides of a privileged worker read.
  await assertDomainAccess(ctx, scope, "read");
  return lessonSchema.strip().parse(camelRow(row));
}

export async function getCatalogBySlug(ctx: AiPolicyContext, slug: string): Promise<CatalogPage> {
  const input = validate(
    z
      .string()
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
      .max(100),
    slug,
  );
  await actorFromContext({ userId: ctx.actor.userId, supabase: ctx.supabase });
  const { data, error } = await ctx.supabase
    .from("academy_courses")
    .select("id")
    .eq("slug", input)
    .maybeSingle();
  if (error) throw new AiError("PROVIDER_UNAVAILABLE", "Não foi possível consultar o curso.");
  if (!data) throw new AiError("NOT_FOUND", "Curso não encontrado ou sem acesso para esta conta.");
  return getCatalog(ctx, { courseId: data.id, limit: 100 });
}

export async function saveCatalogEntity(
  ctx: AiPolicyContext,
  command: CatalogCommand,
): Promise<CatalogRecord> {
  const input = validate(catalogCommandSchema, command);
  const actor = await actorFromContext({ userId: ctx.actor.userId, supabase: ctx.supabase });
  if (["course", "class", "assignment", "enrollment", "plan"].includes(input.entity))
    await assertDomainAccess(ctx, { lessonIds: [] }, "admin");
  const data = unwrap(
    await ctx.supabase.rpc("academy_save_catalog", {
      p_actor: actor.userId,
      p_entity: input.entity,
      p_record: snakeRow(input.record),
      p_expected: input.expectedRevision,
    }),
  );
  if (input.entity === "lesson")
    await (
      await import("./events.server")
    ).dispatchCommittedEvents(input.record.id, input.expectedRevision + 1);
  return schemas[input.entity].strip().parse(camelRow(data));
}

export async function completeLesson(
  ctx: AiPolicyContext,
  lessonId: string,
  version: number,
): Promise<LessonProgress> {
  const input = validate(
    z.object({ lessonId: z.string().uuid(), version: z.number().int().positive() }),
    { lessonId, version },
  );
  const actor = await actorFromContext({ userId: ctx.actor.userId, supabase: ctx.supabase });
  await assertDomainAccess(ctx, { lessonIds: [lessonId] }, "read");
  const data = unwrap(
    await ctx.supabase.rpc("academy_complete_lesson", {
      p_actor: actor.userId,
      p_lesson: input.lessonId,
      p_version: input.version,
    }),
  );
  return progressSchema.parse(camelRow(data));
}

export async function getAcademyPeople(
  ctx: AiPolicyContext,
  role: "aluno" | "professor",
): Promise<AcademyPerson[]> {
  validate(z.enum(["aluno", "professor"]), role);
  await assertDomainAccess(ctx, { lessonIds: [] }, "admin");
  const data = unwrap(
    await ctx.supabase.rpc("academy_people", { p_actor: ctx.actor.userId, p_role: role }),
  );
  return z.array(personSchema).parse(data);
}

export async function setTeacherRole(
  ctx: AiPolicyContext,
  input: { userId: string; enabled: boolean },
): Promise<void> {
  const data = validate(
    z.object({ userId: z.string().uuid(), enabled: z.boolean() }).strict(),
    input,
  );
  await assertDomainAccess(ctx, { lessonIds: [] }, "admin");
  const result = await ctx.supabase.rpc("academy_set_teacher", {
    p_actor: ctx.actor.userId,
    p_user: data.userId,
    p_enabled: data.enabled,
  });
  if (result.error) unwrap(result);
}

export async function getCourseRoster(
  ctx: AiPolicyContext,
  query: { courseId: string; studentId?: string; cursor?: string; limit: number },
): Promise<CourseRosterPage> {
  const input = validate(
    z
      .object({
        courseId: z.string().uuid(),
        studentId: z.string().uuid().optional(),
        cursor: z.string().uuid().optional(),
        limit: z.number().int().min(1).max(100),
      })
      .strict(),
    query,
  );
  const allowedUsers = async () => {
    const actor = await actorFromContext({ userId: ctx.actor.userId, supabase: ctx.supabase });
    if (!actor.roles.some((role) => role === "professor" || role === "admin"))
      throw new AiError("FORBIDDEN", "Apenas o professor responsável pode consultar esta turma.");
    const page = await getCatalog(ctx, { courseId: input.courseId, limit: 1 });
    const assignments = page.assignments.filter(
      (row) => row.teacherUserId === actor.userId && row.active,
    );
    const admin = actor.roles.includes("admin");
    if (!admin && !assignments.length)
      throw new AiError("FORBIDDEN", "Este curso não está atribuído à sua conta.");
    return [
      ...new Set(
        page.enrollments
          .filter(
            (row) =>
              admin ||
              assignments.some(
                (assignment) => assignment.classId === null || assignment.classId === row.classId,
              ),
          )
          .map((row) => row.studentUserId),
      ),
    ].sort();
  };
  const candidates = (await allowedUsers()).filter(
    (id) =>
      (!input.studentId || id === input.studentId.toLowerCase()) &&
      (!input.cursor || id > input.cursor.toLowerCase()),
  );
  const selected = candidates.slice(0, input.limit);
  if (!selected.length) return { people: [], nextCursor: null };
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin
    .from("profiles")
    .select("id,display_name")
    .in("id", selected);
  if (error)
    throw new AiError("PROVIDER_UNAVAILABLE", "Não foi possível consultar os nomes da turma.");
  // Profile RLS is self-only. This bounded lookup discloses names solely for
  // the roster derived from current teaching assignments, checked twice.
  const stillAllowed = new Set(await allowedUsers());
  const people = selected
    .filter((id) => stillAllowed.has(id))
    .map((id) => ({
      userId: id,
      displayName: data.find((row) => row.id === id)?.display_name || "Nome não informado",
    }));
  return {
    people,
    nextCursor: people.length && candidates.length > input.limit ? selected.at(-1)! : null,
  };
}
