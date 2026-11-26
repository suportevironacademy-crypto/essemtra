import { z } from "zod";
import type { AiPolicyContext } from "@/lib/ai/contracts";
import { assertDomainAccess } from "@/lib/ai/policy.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { AiError } from "@/lib/ai/errors";
export const academyOverviewSchema = z
  .object({
    students: z.number().int().nonnegative(),
    teachers: z.number().int().nonnegative(),
    courses: z.number().int().nonnegative(),
    publishedLessons: z.number().int().nonnegative(),
    activeEnrollments: z.number().int().nonnegative(),
  })
  .strict();
export async function getAcademyOverview(
  ctx: AiPolicyContext,
): Promise<z.infer<typeof academyOverviewSchema>> {
  await assertDomainAccess(ctx, { lessonIds: [] }, "admin");
  const now = new Date().toISOString();
  const values = await Promise.all([
    supabaseAdmin
      .from("user_roles")
      .select("user_id", { count: "exact", head: true })
      .eq("role", "aluno"),
    supabaseAdmin
      .from("user_roles")
      .select("user_id", { count: "exact", head: true })
      .eq("role", "professor"),
    supabaseAdmin.from("academy_courses").select("id", { count: "exact", head: true }),
    supabaseAdmin
      .from("academy_lessons")
      .select("id", { count: "exact", head: true })
      .eq("status", "published"),
    supabaseAdmin
      .from("academy_course_enrollments")
      .select("id", { count: "exact", head: true })
      .eq("status", "active")
      .or(`starts_at.is.null,starts_at.lte.${now}`)
      .or(`ends_at.is.null,ends_at.gt.${now}`),
  ]);
  if (values.some((value) => value.error || value.count === null))
    throw new AiError(
      "WORKER_UNAVAILABLE",
      "Não foi possível consultar os registros da plataforma.",
    );
  await assertDomainAccess(ctx, { lessonIds: [] }, "admin");
  return academyOverviewSchema.parse(
    Object.fromEntries(
      ["students", "teachers", "courses", "publishedLessons", "activeEnrollments"].map(
        (key, index) => [key, values[index]!.count],
      ),
    ),
  );
}
