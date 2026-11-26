import type { AiPolicyContext } from "@/lib/ai/contracts";
import { assertDomainAccess } from "@/lib/ai/policy.server";
import { AiError } from "@/lib/ai/errors";
import { enrollmentSchema, planSchema } from "./contracts";
import { camelRow } from "./catalog.server";
import { z } from "zod";

const subscriptionSchema = z.object({
  planId: z.string().min(1).max(40),
  cycle: z.enum(["monthly", "annual"]),
  status: z.enum(["trialing", "active", "expired", "cancelled"]),
  currentPeriodStart: z.string().datetime({ offset: true }),
  currentPeriodEnd: z.string().datetime({ offset: true }),
  monthlyLive: z.number().int().min(1).max(1000),
  autoRenew: z.boolean(),
});

export async function getStudentSubscription(ctx: AiPolicyContext) {
  await assertDomainAccess(ctx, { lessonIds: [] }, "read");
  const now = new Date();
  const dateParts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(now);
  const month = `${dateParts.find((part) => part.type === "year")!.value}-${dateParts.find((part) => part.type === "month")!.value}-01`;
  const [enrollments, plans, subscriptions, catalogue, reservations] = await Promise.all([
    ctx.supabase
      .from("academy_course_enrollments")
      .select("*")
      .eq("student_user_id", ctx.actor.userId)
      .order("id")
      .limit(1001),
    ctx.supabase.from("academy_plans").select("*").order("id").limit(1001),
    ctx.supabase
      .from("academy_subscriptions")
      .select("*")
      .eq("user_id", ctx.actor.userId)
      .maybeSingle(),
    ctx.supabase
      .from("academy_subscription_plans")
      .select("*")
      .order("position")
      .order("id")
      .limit(1001),
    ctx.supabase
      .from("bookings")
      .select("id", { count: "exact", head: true })
      .eq("student_key", ctx.actor.userId)
      .eq("subscription_month", month),
  ]);
  if (
    enrollments.error ||
    plans.error ||
    subscriptions.error ||
    catalogue.error ||
    reservations.error
  )
    throw new AiError("PROVIDER_UNAVAILABLE", "Não foi possível consultar sua assinatura.");
  if (enrollments.data.length > 1000 || plans.data.length > 1000 || catalogue.data.length > 1000)
    throw new AiError("LIMIT_REACHED", "Solicite à administração a consulta das suas matrículas.");
  const owned = enrollments.data.map((row) => enrollmentSchema.strip().parse(camelRow(row)));
  const planIds = new Set(owned.map((row) => row.planId));
  const subscription = subscriptions.data
    ? subscriptionSchema.parse({
        planId: subscriptions.data.plan_id,
        cycle: subscriptions.data.cycle,
        status: subscriptions.data.status,
        currentPeriodStart: new Date(subscriptions.data.current_period_start).toISOString(),
        currentPeriodEnd: new Date(subscriptions.data.current_period_end).toISOString(),
        monthlyLive: subscriptions.data.monthly_live,
        autoRenew: subscriptions.data.auto_renew,
      })
    : null;
  const catalogPlans = catalogue.data.map((row) => ({
    id: row.id,
    title: row.name,
    description: row.tagline,
    monthlyPriceCents: row.monthly_cents,
    annualPriceCents: row.annual_cents,
    monthlyLive: row.monthly_live,
    benefits: row.benefits,
    enabled: row.enabled,
    featured: row.featured,
    position: row.position,
    suggestedWeekly: row.suggested_weekly,
    lessonMinutes: row.lesson_minutes,
  }));
  const reserved = reservations.count;
  if (subscription && reserved === null)
    throw new AiError("PROVIDER_UNAVAILABLE", "Não foi possível confirmar o uso mensal das aulas.");
  await assertDomainAccess(ctx, { lessonIds: [] }, "read");
  return {
    enrollments: owned,
    plans: plans.data
      .filter((row) => planIds.has(row.id))
      .map((row) => planSchema.strip().parse(camelRow(row))),
    serverNow: now.toISOString(),
    subscription,
    catalogPlans,
    liveUsage: subscription
      ? {
          month,
          reserved: reserved!,
          limit: subscription.monthlyLive,
          remaining: Math.max(0, subscription.monthlyLive - reserved!),
        }
      : null,
    renewal: subscription
      ? { autoRenew: subscription.autoRenew, periodEnd: subscription.currentPeriodEnd }
      : null,
    paymentMethod: null,
  };
}
