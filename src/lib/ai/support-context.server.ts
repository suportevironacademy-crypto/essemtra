import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { assessmentResult } from "@/lib/assessments/repository.server";
import {
  gradeSectionSchema,
  membershipSectionSchema,
  planSectionSchema,
  progressSectionSchema,
  studentContextSchema,
  upcomingSectionSchema,
} from "@/lib/support/contracts";
import type { ContextSectionName, StudentContext } from "@/lib/support/contracts";
import type { AiPolicyContext } from "./contracts";
import { assertDomainAccess } from "./policy.server";
import { loadInternalAiConfig } from "./config.server";
const schemas = {
  enrollments: membershipSectionSchema,
  plans: planSectionSchema,
  progress: progressSectionSchema,
  grades: gradeSectionSchema,
  nextLessons: upcomingSectionSchema,
};
async function validateFactScopes(ctx: AiPolicyContext, section: unknown) {
  const value = z.object({ state: z.string(), data: z.unknown() }).parse(section);
  if (value.state !== "available") return;
  const ids = new Set<string>();
  if (Array.isArray(value.data))
    for (const item of value.data) {
      const parsed = z.object({ lessonId: z.string().uuid() }).passthrough().safeParse(item);
      if (parsed.success) ids.add(parsed.data.lessonId);
    }
  const grades = z
    .object({
      released: z.array(z.object({ lessonIds: z.array(z.string().uuid()) }).passthrough()),
    })
    .passthrough()
    .safeParse(value.data);
  if (grades.success)
    grades.data.released.forEach((row) => row.lessonIds.forEach((id) => ids.add(id)));
  const all = [...ids];
  for (let offset = 0; offset < all.length; offset += 60)
    await assertDomainAccess(ctx, { lessonIds: all.slice(offset, offset + 60) }, "read");
}
export async function getStudentContext(ctx: AiPolicyContext): Promise<StudentContext> {
  await assertDomainAccess(ctx, { lessonIds: [] }, "read");
  const result = studentContextSchema.parse(
    assessmentResult(
      await supabaseAdmin.rpc("ai_support_context", { p_actor: ctx.actor.userId, p_master: true }),
    ),
  );
  await loadInternalAiConfig(result.configVersion);
  await Promise.all(
    Object.keys(schemas).map((key) => validateFactScopes(ctx, result[key as ContextSectionName])),
  );
  await assertDomainAccess(ctx, { lessonIds: [] }, "read");
  return result;
}
export async function getSupportSection<K extends ContextSectionName>(
  ctx: AiPolicyContext,
  section: K,
): Promise<StudentContext[K]> {
  await assertDomainAccess(ctx, { lessonIds: [] }, "read");
  const raw = z.record(z.unknown()).parse(
    assessmentResult(
      await supabaseAdmin.rpc("ai_support_context", {
        p_actor: ctx.actor.userId,
        p_master: false,
        p_sections: [section],
      }),
    ),
  );
  await loadInternalAiConfig(z.number().int().positive().parse(raw["configVersion"]));
  const value = schemas[section].parse(raw[section]) as StudentContext[K];
  await validateFactScopes(ctx, value);
  await assertDomainAccess(ctx, { lessonIds: [] }, "read");
  return value;
}
