import { randomUUID } from "node:crypto";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { recommendContent } from "@/lib/ai/recommendations.server";
import { getStudentContext } from "@/lib/ai/support-context.server";
import { getAiConfig, saveAiConfig } from "@/lib/ai/config.server";
import { completeLesson } from "@/lib/academy/catalog.server";
import { supportFixture, configureSupportAi } from "./fixtures/ai-support-context";
vi.mock("@/lib/assessments/deadline-dispatch.server", () => ({
  dispatchAttemptDeadline: async () => `fixture-${randomUUID()}`,
}));
describe.skipIf(!process.env["VYRON_TEST_DATABASE_URL"])(
  "grounded recommendation selection",
  () => {
    let fixture: Awaited<ReturnType<typeof supportFixture>>,
      selected: string[],
      lastPrompt = "",
      duringResponse: (() => Promise<void>) | null = null;
    beforeAll(async () => {
      fixture = await supportFixture();
    });
    beforeEach(async () => {
      await configureSupportAi(fixture.admin);
      selected = [fixture.lesson.id];
      lastPrompt = "";
      duringResponse = null;
      const network = globalThis.fetch;
      vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(input instanceof Request ? input.url : String(input));
        if (url.hostname !== "api.openai.com") return network(input, init);
        lastPrompt = String(init?.body);
        if (duringResponse) {
          const callback = duringResponse;
          duringResponse = null;
          await callback();
        }
        return Response.json({
          id: "resp_recommend",
          created_at: 1000,
          model: "fixture-support-generation",
          output: [
            {
              type: "message",
              id: "msg_1",
              role: "assistant",
              content: [
                {
                  type: "output_text",
                  text: JSON.stringify({ lessonIds: selected }),
                  annotations: [],
                },
              ],
            },
          ],
          usage: {
            input_tokens: 80,
            output_tokens: 20,
            input_tokens_details: { cached_tokens: 0 },
            output_tokens_details: { reasoning_tokens: 0 },
          },
        });
      });
    });
    afterEach(async () => {
      vi.unstubAllGlobals();
      const current = await getAiConfig(fixture.admin);
      await saveAiConfig(fixture.admin, {
        expectedVersion: current.version,
        patch: { enabled: false },
      });
    });
    it("does not use a pending grade as a performance signal", async () => {
      await expect(
        recommendContent(fixture.student, { attemptId: fixture.attempt.id }),
      ).rejects.toMatchObject({ code: "CONTENT_NOT_READY" });
      expect(lastPrompt).toBe("");
    });
    it("uses released facts and actual source IDs, and rejects an invented lesson", async () => {
      await fixture.release();
      const result = await recommendContent(fixture.student, { attemptId: fixture.attempt.id });
      expect(result[0]).toMatchObject({
        lessonId: fixture.lesson.id,
        title: fixture.lesson.title,
        url: `/aula/${fixture.lesson.id}`,
        signal: "released_result",
      });
      expect(result[0]!.sourceIds.length).toBeGreaterThan(0);
      selected = [randomUUID()];
      await expect(
        recommendContent(fixture.student, { attemptId: fixture.attempt.id }),
      ).rejects.toMatchObject({ code: "INVALID_OUTPUT" });
    });
    it("does not recover grades through recommendations when read_grades is disabled", async () => {
      const current = await getAiConfig(fixture.admin);
      await saveAiConfig(fixture.admin, {
        expectedVersion: current.version,
        patch: { permissions: { ...current.permissions, read_grades: false } },
      });
      await expect(
        recommendContent(fixture.student, { attemptId: fixture.attempt.id }),
      ).rejects.toMatchObject({ code: "TOOL_DISABLED" });
      expect((await getStudentContext(fixture.student)).grades).toEqual({
        state: "not_permitted",
        data: null,
      });
      await recommendContent(fixture.student, {});
      expect(lastPrompt).not.toContain("PRIVATE_GRADE_FEEDBACK_SENTINEL");
    });
    it("rechecks completion before returning a recommendation based on unfinished progress", async () => {
      duringResponse = async () => {
        await completeLesson(fixture.student, fixture.lesson.id, fixture.lesson.version);
      };
      expect(await recommendContent(fixture.student, {})).toEqual([]);
    });
  },
);
