import { beforeAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { supportFixture } from "./fixtures/ai-support-context";
import {
  configureLocalServerEnvironment,
  fixtureIds,
  localFixtureClient,
} from "./fixtures/ai-foundation";
import { actorFromContext } from "@/lib/ai/policy.server";
import { getStudentSubscription } from "@/lib/academy/subscription.server";
vi.mock("@/lib/assessments/deadline-dispatch.server", () => ({
  dispatchAttemptDeadline: async () => `fixture-${randomUUID()}`,
}));

describe.skipIf(!process.env["VYRON_TEST_DATABASE_URL"])("own subscription details", () => {
  beforeAll(configureLocalServerEnvironment);
  it("uses the authenticated identity and preserves unknown billing and usage", async () => {
    const supabase = await localFixtureClient(fixtureIds.studentA);
    const result = await getStudentSubscription({
      actor: await actorFromContext({ userId: fixtureIds.studentA, supabase }),
      supabase,
      execution: { mode: "session" },
    });
    expect(result.enrollments.length).toBeGreaterThan(0);
    expect(result.enrollments.every((row) => row.studentUserId === fixtureIds.studentA)).toBe(true);
    expect(result.liveUsage).toBeNull();
    expect(result.renewal).toBeNull();
    expect(result.paymentMethod).toBeNull();
    expect(result.serverNow).toMatch(/^\d{4}-/);
  });
  it("reads the actual subscription, contracted quota and current catalogue without changing billing", async () => {
    const fixture = await supportFixture();
    const now = new Date(),
      end = new Date(now.getTime() + 214 * 86400000).toISOString();
    const row = {
      user_id: fixture.student.actor.userId,
      plan_id: "plus",
      cycle: "annual",
      status: "active",
      current_period_start: now.toISOString(),
      current_period_end: end,
      monthly_live: 6,
      auto_renew: false,
    };
    expect((await fixture.service.from("academy_subscriptions").insert(row)).error).toBeNull();
    const before = (
      await fixture.service
        .from("academy_subscriptions")
        .select("*")
        .eq("user_id", row.user_id)
        .single()
    ).data;
    const courseId = randomUUID();
    expect(
      (
        await fixture.service.from("academy_records").insert({
          id: courseId,
          kind: "courses",
          title: "Subscription quota fixture",
          data: { lang: "Português", level: "A1" },
          owner_id: fixture.teacher.actor.userId,
          published: true,
        })
      ).error,
    ).toBeNull();
    const localParts = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Sao_Paulo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(now);
    const year = Number(localParts.find((part) => part.type === "year")!.value),
      month = Number(localParts.find((part) => part.type === "month")!.value),
      day = localParts.find((part) => part.type === "day")!.value;
    const today = `${year}-${String(month).padStart(2, "0")}-${day}`,
      nextMonth = new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
    for (const date of [today, nextMonth]) {
      const roomId = randomUUID();
      expect(
        (
          await fixture.service.from("rooms").insert({
            id: roomId,
            course_id: courseId,
            owner_id: fixture.teacher.actor.userId,
            lang: "Português",
            level: "A1",
            theme: "Quota fixture",
            descr: "Fixture",
            prof: "Professor",
            date_label: date,
            time: "23:59",
            capacity: 10,
            seats: 0,
            live: false,
            custom: true,
          })
        ).error,
      ).toBeNull();
      expect(
        (
          await fixture.student.supabase
            .from("bookings")
            .insert({ room_id: roomId, student_key: fixture.student.actor.userId })
        ).error,
      ).toBeNull();
    }
    const result = await getStudentSubscription(fixture.student);
    expect(result.subscription).toMatchObject({
      planId: "plus",
      cycle: "annual",
      status: "active",
      monthlyLive: 6,
      currentPeriodEnd: end,
    });
    expect(result.catalogPlans.find((plan) => plan.id === "plus")).toMatchObject({
      title: "VYRON Pro",
      monthlyLive: 8,
      monthlyPriceCents: 8990,
      annualPriceCents: 98890,
    });
    expect(result.liveUsage).toMatchObject({ reserved: 1, limit: 6, remaining: 5 });
    expect(result.renewal).toMatchObject({ autoRenew: false, periodEnd: end });
    expect(
      (
        await fixture.service
          .from("academy_subscriptions")
          .select("*")
          .eq("user_id", row.user_id)
          .single()
      ).data,
    ).toEqual(before);
    expect(
      (
        await fixture.service
          .from("academy_checkout_requests")
          .select("id")
          .eq("user_id", row.user_id)
      ).data,
    ).toEqual([]);
    const other = await localFixtureClient(fixtureIds.studentB);
    const foreign = await getStudentSubscription({
      actor: await actorFromContext({ userId: fixtureIds.studentB, supabase: other }),
      supabase: other,
      execution: { mode: "session" },
    });
    expect(foreign.subscription).toBeNull();
    expect(foreign.liveUsage).toBeNull();
  });
});
