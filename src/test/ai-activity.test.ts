import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { listAiActivity, markAiNotificationRead } from "@/lib/ai/notifications.server";
import { supportFixture } from "./fixtures/ai-support-context";
import { localFixtureClient, fixtureIds } from "./fixtures/ai-foundation";
import { actorFromContext } from "@/lib/ai/policy.server";
import { getAiConfig } from "@/lib/ai/config.server";
vi.mock("@/lib/assessments/deadline-dispatch.server", () => ({
  dispatchAttemptDeadline: async () => `fixture-${randomUUID()}`,
}));
vi.mock("@/lib/ai/event-dispatch.server", () => ({
  dispatchAiEventWorkflow: async () => `fixture-${randomUUID()}`,
}));
describe.skipIf(!process.env["VYRON_TEST_DATABASE_URL"])(
  "real persisted activity and own notifications",
  () => {
    let fixture: Awaited<ReturnType<typeof supportFixture>>;
    beforeAll(async () => {
      fixture = await supportFixture();
    });
    it("creates one own result notice only after human release and preserves read state after reload", async () => {
      expect(
        (await listAiActivity(fixture.student, { limit: 50 })).items.filter(
          (i) => i.kind === "notification",
        ),
      ).toEqual([]);
      await fixture.release();
      const first = await listAiActivity(fixture.student, { limit: 50 });
      expect(first.unreadCount).toBe(1);
      const notice = first.items.find((i) => i.kind === "notification");
      expect(notice?.kind).toBe("notification");
      if (notice?.kind !== "notification") throw Error("notice absent");
      expect(notice.notification.url).toBe(
        `/avaliacoes/${fixture.version.id}/resultado?attemptId=${fixture.attempt.id}`,
      );
      expect(JSON.stringify(notice)).not.toContain("PRIVATE_GRADE_FEEDBACK_SENTINEL");
      await markAiNotificationRead(fixture.student, notice.id);
      await markAiNotificationRead(fixture.student, notice.id);
      const after = await listAiActivity(fixture.student, { limit: 50 });
      expect(after.unreadCount).toBe(0);
      expect(after.items.filter((i) => i.kind === "notification")).toHaveLength(1);
      const otherClient = await localFixtureClient(fixtureIds.studentB),
        other = {
          ...fixture.student,
          supabase: otherClient,
          actor: await actorFromContext({ userId: fixtureIds.studentB, supabase: otherClient }),
        };
      await expect(markAiNotificationRead(other, notice.id)).rejects.toMatchObject({
        code: "NOT_FOUND",
      });
      expect(
        (await listAiActivity(other, { limit: 50 })).items.some((i) => i.id === notice.id),
      ).toBe(false);
      expect(
        (await otherClient.from("ai_notifications").select("id").eq("id", notice.id)).data,
      ).toEqual([]);
      expect(
        (
          await fixture.student.supabase
            .from("ai_notifications")
            .update({ read_at: null })
            .eq("id", notice.id)
        ).error,
      ).not.toBeNull();
    });
    it("deduplicates repeated terminal callbacks, pages stable rows and hides revoked course scope", async () => {
      const ids: string[] = [];
      for (let n = 0; n < 3; n++) {
        const result = await fixture.service.rpc("ai_enqueue_job", {
          p_actor: fixture.teacher.actor.userId,
          p_config: (await getAiConfig(fixture.admin)).version,
          p_request: {
            operation: "generate_exam",
            scope: { courseId: fixture.lesson.courseId, lessonIds: [fixture.lesson.id] },
            idempotencyKey: `notification-${randomUUID()}`,
            payload: {},
          },
        });
        expect(result.error).toBeNull();
        const id = (result.data as { id: string }).id;
        ids.push(id);
        expect(
          (
            await fixture.service
              .from("ai_jobs")
              .update({
                status: "failed",
                error_code: "PROVIDER_UNAVAILABLE",
                finished_at: new Date().toISOString(),
              })
              .eq("id", id)
          ).error,
        ).toBeNull();
        expect(
          (await fixture.service.from("ai_jobs").update({ progress: 1 }).eq("id", id)).error,
        ).toBeNull();
      }
      expect(
        (await fixture.service.from("ai_notifications").select("id").in("job_id", ids)).data,
      ).toHaveLength(3);
      const seen = new Set<string>();
      let cursor: string | undefined;
      for (let n = 0; n < 4; n++) {
        const page = await listAiActivity(fixture.teacher, {
          limit: 2,
          ...(cursor ? { cursor } : {}),
        });
        for (const i of page.items) {
          expect(seen.has(`${i.kind}:${i.id}`)).toBe(false);
          seen.add(`${i.kind}:${i.id}`);
        }
        if (!page.nextCursor) break;
        cursor = page.nextCursor;
      }
      for (const id of ids) expect(seen.has(`job:${id}`)).toBe(true);
      const revoke = await fixture.service
        .from("academy_course_enrollments")
        .update({ status: "suspended" })
        .eq("id", fixture.enrollment.id)
        .select("id");
      expect(revoke.error).toBeNull();
      expect(revoke.data).toHaveLength(1);
      expect(
        (await listAiActivity(fixture.student, { limit: 50 })).items.filter(
          (i) => i.kind === "notification",
        ),
      ).toEqual([]);
      expect((await fixture.student.supabase.from("ai_notifications").select("id")).data).toEqual(
        [],
      );
      await fixture.service
        .from("academy_course_enrollments")
        .update({ status: "active" })
        .eq("id", fixture.enrollment.id);
    });
  },
);
