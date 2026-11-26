import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { supportFixture } from "./fixtures/ai-support-context";
import {
  getLegacyCatalog,
  getLegacyRecord,
  getLegacyRoom,
  getLegacyRecording,
} from "@/lib/academy/legacy-catalog.server";
import { getCatalog } from "@/lib/academy/catalog.server";
import { fixtureIds, localFixtureClient } from "./fixtures/ai-foundation";
import { actorFromContext } from "@/lib/ai/policy.server";
vi.mock("@/lib/assessments/deadline-dispatch.server", () => ({
  dispatchAttemptDeadline: async () => `fixture-${randomUUID()}`,
}));
describe.skipIf(!process.env["VYRON_TEST_DATABASE_URL"])(
  "official legacy catalog read compatibility",
  () => {
    let fixture: Awaited<ReturnType<typeof supportFixture>>;
    const courseId = randomUUID(),
      lessonId = randomUUID(),
      materialId = randomUUID(),
      roomId = randomUUID();
    beforeAll(async () => {
      fixture = await supportFixture();
      for (const result of [
        await fixture.service.from("academy_records").insert({
          id: courseId,
          kind: "courses",
          title: "Legacy official course",
          data: {
            lang: "Português",
            level: "A1",
            description: "Official persisted legacy description",
          },
          owner_id: fixture.teacher.actor.userId,
          published: true,
        }),
        await fixture.service.from("academy_records").insert([
          {
            id: lessonId,
            kind: "lessons",
            title: "Legacy official lesson",
            data: {
              courseId,
              body: "Legacy official learning content",
              videoUrl: "https://example.test/official.mp4",
            },
            owner_id: fixture.teacher.actor.userId,
            published: true,
          },
          {
            id: materialId,
            kind: "materials",
            title: "Legacy material needing regularization",
            data: {
              courseId,
              url: "javascript:alert(1)",
              internalSecret: "LEGACY_PRIVATE_UNKNOWN_FIELD",
            },
            owner_id: fixture.teacher.actor.userId,
            published: true,
          },
        ]),
        await fixture.service.from("academy_enrollments").insert({
          student_id: fixture.student.actor.userId,
          teacher_id: fixture.teacher.actor.userId,
          course_id: courseId,
          status: "active",
        }),
        await fixture.service
          .from("academy_progress")
          .insert({ user_id: fixture.student.actor.userId, lesson_id: lessonId }),
        await fixture.service.from("rooms").insert({
          id: roomId,
          owner_id: fixture.teacher.actor.userId,
          course_id: courseId,
          lesson_id: lessonId,
          lang: "Português",
          level: "A1",
          theme: "Official legacy meeting",
          prof: "Professor da matrícula",
          descr: "Encontro oficial",
          date_label: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
          time: "19:00",
          seats: 0,
          capacity: 10,
          live: true,
          custom: true,
        }),
        await fixture.student.supabase
          .from("bookings")
          .insert({ room_id: roomId, student_key: fixture.student.actor.userId }),
        await fixture.service
          .from("academy_meetings")
          .insert({ room_id: roomId, url: "https://example.test/official-meeting" }),
      ])
        expect(result.error).toBeNull();
    });
    it("keeps legacy courses, lessons, progress and rooms reachable beside canonical content", async () => {
      const catalog = await getLegacyCatalog(fixture.student, { kind: "courses", limit: 100 });
      expect(catalog.items).toContainEqual(
        expect.objectContaining({ id: courseId, title: "Legacy official course" }),
      );
      const lesson = await getLegacyRecord(fixture.student, lessonId);
      expect(lesson).toMatchObject({
        body: "Legacy official learning content",
        videoUrl: "https://example.test/official.mp4",
        completedAt: expect.any(String),
        needsRegularization: false,
      });
      expect(lesson.version).toMatch(/^legacy:[0-9a-f]{64}$/);
      expect(await getLegacyRoom(fixture.student, roomId)).toMatchObject({
        id: roomId,
        meetingUrl: "https://example.test/official-meeting",
        courseId,
        lessonId,
      });
      expect(
        (await getCatalog(fixture.student, { limit: 100 })).courses.some(
          (row) => row.id === fixture.lesson.courseId,
        ),
      ).toBe(true);
      expect(
        (await getLegacyCatalog(fixture.student, { kind: "progress", limit: 100 })).items.some(
          (row) => row.id === lessonId,
        ),
      ).toBe(true);
    });
    it("never maps an account by name and rechecks revoked legacy membership", async () => {
      const supabase = await localFixtureClient(fixtureIds.studentB);
      const other = {
        actor: await actorFromContext({ userId: fixtureIds.studentB, supabase }),
        supabase,
        execution: { mode: "session" as const },
      };
      await expect(getLegacyRecord(other, lessonId)).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(getLegacyRoom(other, roomId)).rejects.toMatchObject({ code: "NOT_FOUND" });
      expect(
        (await getLegacyCatalog(other, { kind: "progress", limit: 100 })).items.some(
          (row) => row.id === lessonId,
        ),
      ).toBe(false);
      expect(
        (
          await fixture.service
            .from("academy_enrollments")
            .update({ status: "paused" })
            .eq("course_id", courseId)
            .eq("student_id", fixture.student.actor.userId)
        ).error,
      ).toBeNull();
      try {
        await expect(getLegacyRecord(fixture.student, lessonId)).rejects.toMatchObject({
          code: "NOT_FOUND",
        });
      } finally {
        await fixture.service
          .from("academy_enrollments")
          .update({ status: "active" })
          .eq("course_id", courseId)
          .eq("student_id", fixture.student.actor.userId);
      }
    });
    it("redacts unsupported data and unsafe links while exposing explicit regularization metadata", async () => {
      const material = await getLegacyRecord(fixture.admin, materialId);
      expect(material).toMatchObject({ id: materialId, needsRegularization: true, url: null });
      expect(JSON.stringify(material)).not.toContain("LEGACY_PRIVATE_UNKNOWN_FIELD");
      expect(JSON.stringify(material)).not.toContain("javascript:");
      await expect(
        getLegacyCatalog(
          {
            ...fixture.student,
            supabase: fixture.service,
            execution: { mode: "worker", jobId: randomUUID() },
          },
          { kind: "courses", limit: 100 },
        ),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    });
    it("opens an existing private recording only through its current authorized legacy session", async () => {
      const sessionId = randomUUID(),
        path = `fixture/${sessionId}.mp4`;
      expect(
        (
          await fixture.service.storage
            .from("vyron-live-recordings")
            .upload(path, new TextEncoder().encode("Local recording bytes"), {
              contentType: "video/mp4",
            })
        ).error,
      ).toBeNull();
      expect(
        (
          await fixture.service.from("academy_live_sessions").insert({
            id: sessionId,
            room_id: roomId,
            course_id: courseId,
            lesson_id: lessonId,
            teacher_id: fixture.teacher.actor.userId,
            livekit_room_name: `fixture_${sessionId}`,
            status: "recording_ready",
            recording_status: "ready",
            recording_bucket: "vyron-live-recordings",
            storage_path: path,
          })
        ).error,
      ).toBeNull();
      const recording = await getLegacyRecording(fixture.student, roomId);
      expect(await (await fetch(recording.url)).text()).toBe("Local recording bytes");
      const supabase = await localFixtureClient(fixtureIds.studentB);
      await expect(
        getLegacyRecording(
          {
            actor: await actorFromContext({ userId: fixtureIds.studentB, supabase }),
            supabase,
            execution: { mode: "session" },
          },
          roomId,
        ),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
    });
  },
);
