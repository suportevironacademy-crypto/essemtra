import { randomUUID } from "node:crypto";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createSupportConversation,
  sendSupportMessage,
  getSupportConversation,
} from "@/lib/support/conversation.server";
import { getAiJob, runAiJob, reconcileAiJob } from "@/lib/ai/jobs.server";
import { Client } from "pg";
import { getAiConfig, saveAiConfig } from "@/lib/ai/config.server";
import { saveHelpArticle } from "@/lib/support/help.server";
import { supportFixture, configureSupportAi } from "./fixtures/ai-support-context";
import { actorFromContext } from "@/lib/ai/policy.server";
import { localFixtureClient } from "./fixtures/ai-foundation";
import { lessonTextSource } from "@/lib/ai/sources.server";
vi.mock("@/lib/assessments/deadline-dispatch.server", () => ({
  dispatchAttemptDeadline: async () => `fixture-${randomUUID()}`,
}));
vi.mock("@/lib/ai/dispatch.server", () => ({
  dispatchAiWorkflow: async () => `fixture-chat-${randomUUID()}`,
  aiWorkflowState: async () => "failed",
}));
describe.skipIf(!process.env["VYRON_TEST_DATABASE_URL"])(
  "persisted grounded support conversations",
  () => {
    let fixture: Awaited<ReturnType<typeof supportFixture>>,
      prompts: string[],
      step: number,
      references: string[],
      duringResponse: (() => Promise<void>) | null;
    let responseMode: "empty" | "help" | "plan" | "loop" | "lesson" | "material";
    beforeAll(async () => {
      fixture = await supportFixture();
    });
    beforeEach(async () => {
      const config = await configureSupportAi(fixture.admin);
      await saveAiConfig(fixture.admin, {
        expectedVersion: config.version,
        patch: { limits: { ...config.limits, maxToolSteps: 5 } },
      });
      prompts = [];
      step = 0;
      references = [];
      duringResponse = null;
      responseMode = "empty";
      const network = globalThis.fetch;
      vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(input instanceof Request ? input.url : String(input));
        if (url.hostname !== "api.openai.com") return network(input, init);
        if (url.pathname.endsWith("/embeddings")) {
          const embeddingInput = JSON.parse(String(init?.body)).input as string | string[];
          const embeddingText = Array.isArray(embeddingInput) ? embeddingInput[0]! : embeddingInput;
          return Response.json({
            object: "list",
            model: "fixture-support-embedding",
            data: [
              {
                index: 0,
                object: "embedding",
                embedding: embeddingText.startsWith("Material sobre saldo") ? [0.5, 0.5] : [1, 0],
              },
            ],
            usage: { prompt_tokens: 4, total_tokens: 4 },
          });
        }
        const prompt = String(init?.body);
        prompts.push(prompt);
        step++;
        if (duringResponse && step === 2) {
          const callback = duringResponse;
          duringResponse = null;
          await callback();
        }
        const output =
          (step === 1 && responseMode !== "empty") || responseMode === "loop"
            ? [
                {
                  type: "function_call",
                  call_id: `call_support_${step}`,
                  id: `fc_support_${step}`,
                  name:
                    responseMode === "help"
                      ? "search_help"
                      : responseMode === "lesson" || responseMode === "material"
                        ? responseMode === "lesson"
                          ? "search_lessons"
                          : "search_materials"
                        : "read_plan",
                  arguments:
                    responseMode === "help"
                      ? JSON.stringify({ query: "recuperação acesso" })
                      : responseMode === "lesson" || responseMode === "material"
                        ? JSON.stringify({ query: "planejar saldo", limit: 5 })
                        : "{}",
                },
              ]
            : [
                {
                  type: "message",
                  id: `msg_${step}`,
                  role: "assistant",
                  content: [
                    {
                      type: "output_text",
                      text: JSON.stringify({
                        references,
                        sections: responseMode === "plan" ? ["plans"] : [],
                        insufficient: responseMode === "empty",
                        offerHuman: true,
                      }),
                      annotations: [],
                    },
                  ],
                },
              ];
        return Response.json({
          id: `resp_chat_${step}`,
          created_at: 1000,
          model: "fixture-support-generation",
          output,
          usage: {
            input_tokens: 70,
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
    it("recovers one message and one job when the process loses the append response after commit", async () => {
      const conversation = await createSupportConversation(fixture.student, { lessonIds: [] });
      const network = globalThis.fetch;
      let lost = false;
      vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(input instanceof Request ? input.url : String(input));
        const response = await network(input, init);
        if (
          !lost &&
          /\/rpc\/ai_(append_support_message|enqueue_support_message)$/.test(url.pathname) &&
          response.ok
        ) {
          lost = true;
          throw Error("Local simulated process loss after database commit");
        }
        return response;
      });
      await expect(
        sendSupportMessage(fixture.student, {
          conversationId: conversation.id,
          text: "Persist this intent across a restart",
          idempotencyKey: randomUUID(),
        }),
      ).rejects.toBeDefined();
      expect(lost).toBe(true);
      const supabase = await localFixtureClient(fixture.student.actor.userId);
      const ctx = { ...fixture.student, supabase };
      const restored = await getSupportConversation(ctx, conversation.id);
      expect(restored.messages).toHaveLength(1);
      expect(restored.jobs).toHaveLength(1);
      await reconcileAiJob(ctx, restored.jobs[0]!.id);
      const executions = await Promise.allSettled([
        runAiJob(restored.jobs[0]!.id),
        runAiJob(restored.jobs[0]!.id),
      ]);
      expect(executions.filter((result) => result.status === "fulfilled")).toHaveLength(1);
      expect(
        executions
          .filter((result) => result.status === "rejected")
          .map((result) => result.reason.code),
      ).toEqual(["WORKER_UNAVAILABLE"]);
      const complete = await getSupportConversation(ctx, conversation.id);
      expect(complete.messages).toHaveLength(2);
      expect(complete.messages.filter((row) => row.role === "assistant")).toHaveLength(1);
      expect(prompts).toHaveLength(1);
    });
    it("rolls back a message if its durable job cannot be persisted", async () => {
      const conversation = await createSupportConversation(fixture.student, { lessonIds: [] });
      const databaseUrl = process.env["VYRON_TEST_DATABASE_URL"]!;
      if (new URL(databaseUrl).hostname !== "127.0.0.1" || new URL(databaseUrl).port !== "54322")
        throw Error("Local fault injection only.");
      const db = new Client({ connectionString: databaseUrl });
      await db.connect();
      const input = {
        conversationId: conversation.id,
        text: "Atomic message and job",
        idempotencyKey: randomUUID(),
      };
      try {
        await db.query(
          `create function public.fixture_chat_enqueue_failure() returns trigger language plpgsql as $$ begin if new.actor_id='${fixture.student.actor.userId}'::uuid and new.operation='support_chat' then raise exception 'fixture enqueue failure'; end if; return new; end $$; create trigger fixture_chat_enqueue_failure before insert on public.ai_jobs for each row execute function public.fixture_chat_enqueue_failure()`,
        );
        await expect(sendSupportMessage(fixture.student, input)).rejects.toBeDefined();
        expect((await getSupportConversation(fixture.student, conversation.id)).messages).toEqual(
          [],
        );
      } finally {
        await db.query(
          "drop trigger if exists fixture_chat_enqueue_failure on public.ai_jobs; drop function if exists public.fixture_chat_enqueue_failure()",
        );
        await db.end();
      }
      const [first, repeated] = await Promise.all([
        sendSupportMessage(fixture.student, input),
        sendSupportMessage(fixture.student, input),
      ]);
      expect(first.message.id).toBe(repeated.message.id);
      expect(first.job.id).toBe(repeated.job.id);
    });
    it("serializes two tabs, deduplicates an operation and answers only its target after restart", async () => {
      const conversation = await createSupportConversation(fixture.student, { lessonIds: [] });
      const key = randomUUID();
      const [first, repeated] = await Promise.all([
        sendSupportMessage(fixture.student, {
          conversationId: conversation.id,
          text: "FIRST_TARGET",
          idempotencyKey: key,
        }),
        sendSupportMessage(fixture.student, {
          conversationId: conversation.id,
          text: "FIRST_TARGET",
          idempotencyKey: key,
        }),
      ]);
      expect(first.message.id).toBe(repeated.message.id);
      expect(first.job.id).toBe(repeated.job.id);
      const future = await sendSupportMessage(fixture.student, {
        conversationId: conversation.id,
        text: "FUTURE_SECRET_SENTINEL",
        idempotencyKey: randomUUID(),
      });
      expect(future.message.sequence).toBeGreaterThan(first.message.sequence);
      const result = await runAiJob(first.job.id);
      await runAiJob(first.job.id);
      expect(prompts).toHaveLength(1);
      expect(prompts[0]).not.toContain("FUTURE_SECRET_SENTINEL");
      expect(result.resultRef).toMatch(/^[0-9a-f-]{36}$/);
      const supabase = await localFixtureClient(fixture.student.actor.userId),
        ctx = {
          ...fixture.student,
          supabase,
          actor: await actorFromContext({ userId: fixture.student.actor.userId, supabase }),
        };
      const restored = await getSupportConversation(ctx, conversation.id);
      const replies = restored.messages.filter((row) => row.replyToMessageId === first.message.id);
      expect(replies).toHaveLength(1);
      expect(replies[0]).toMatchObject({ insufficient: true, offerHuman: true });
      expect(replies[0]!.text).toContain("informações suficientes");
      await expect(
        sendSupportMessage(ctx, {
          conversationId: conversation.id,
          text: "CHANGED",
          idempotencyKey: key,
        }),
      ).rejects.toMatchObject({ code: "CONFLICT" });
    });
    it("denies another account and administrator access to private conversations and raw answer content", async () => {
      const conversation = await createSupportConversation(fixture.student, { lessonIds: [] });
      await sendSupportMessage(fixture.student, {
        conversationId: conversation.id,
        text: "PRIVATE_CHAT_SENTINEL",
        idempotencyKey: randomUUID(),
      });
      await expect(getSupportConversation(fixture.admin, conversation.id)).rejects.toMatchObject({
        code: "NOT_FOUND",
      });
      await expect(
        sendSupportMessage(fixture.teacher, {
          conversationId: conversation.id,
          text: "OTHER",
          idempotencyKey: randomUUID(),
        }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
      expect(
        (
          await fixture.admin.supabase
            .from("ai_conversations")
            .select("id")
            .eq("id", conversation.id)
        ).data,
      ).toEqual([]);
      expect(
        (
          await fixture.student.supabase
            .from("ai_messages")
            .select("content")
            .eq("conversation_id", conversation.id)
        ).error,
      ).not.toBeNull();
    });
    it("meters each physical tool step and persists only validated official help references", async () => {
      const article = await saveHelpArticle(fixture.admin, {
        id: randomUUID(),
        revision: 0,
        slug: `chat-${randomUUID()}`,
        title: "Recuperação de acesso",
        body: "A recuperação de acesso começa pela tela de entrada.",
        tags: [],
        status: "published",
      });
      responseMode = "help";
      references = [`help:${article.id}:${article.revision}`];
      const conversation = await createSupportConversation(fixture.student, { lessonIds: [] }),
        sent = await sendSupportMessage(fixture.student, {
          conversationId: conversation.id,
          text: "Como recuperar acesso?",
          idempotencyKey: randomUUID(),
        });
      await runAiJob(sent.job.id);
      expect(prompts).toHaveLength(2);
      const messages = (await getSupportConversation(fixture.student, conversation.id)).messages;
      expect(messages.at(-1)!.sources[0]).toMatchObject({
        title: article.title,
        url: `/assistente?helpId=${article.id}`,
        excerpt: article.body,
      });
      const usage = await fixture.service
        .from("ai_usage_events")
        .select("id,input_tokens,output_tokens")
        .like("request_id", `${sent.job.id}:%`);
      expect(usage.data).toHaveLength(2);
      expect(usage.data!.every((row) => row.input_tokens === 70 && row.output_tokens === 20)).toBe(
        true,
      );
      const answerId = messages.at(-1)!.id;
      await saveHelpArticle(fixture.admin, { ...article, status: "draft" });
      const refreshed = (
        await getSupportConversation(fixture.student, conversation.id)
      ).messages.find((row) => row.id === answerId)!;
      expect(refreshed.sources).toEqual([]);
      expect(refreshed.text).not.toContain(article.body);
      expect(refreshed.insufficient).toBe(true);
    });
    it("rejects a source revoked between tool use and persistence", async () => {
      const article = await saveHelpArticle(fixture.admin, {
        id: randomUUID(),
        revision: 0,
        slug: `revoked-${randomUUID()}`,
        title: "Recuperação de acesso",
        body: "REVOCATION_PRIVATE_CONTENT",
        tags: [],
        status: "published",
      });
      responseMode = "help";
      references = [`help:${article.id}:${article.revision}`];
      duringResponse = async () => {
        await saveHelpArticle(fixture.admin, { ...article, status: "draft" });
      };
      const conversation = await createSupportConversation(fixture.student, { lessonIds: [] }),
        sent = await sendSupportMessage(fixture.student, {
          conversationId: conversation.id,
          text: "Recuperação acesso",
          idempotencyKey: randomUUID(),
        });
      await expect(runAiJob(sent.job.id)).rejects.toMatchObject({ code: "CONTENT_NOT_READY" });
      expect(
        (await getSupportConversation(fixture.student, conversation.id)).messages,
      ).toHaveLength(1);
      expect((await getAiJob(fixture.student, sent.job.id)).errorCode).toBe("CONTENT_NOT_READY");
    });
    it("reads the official subscription through the worker without inventing a paid price", async () => {
      const fixture = await supportFixture();
      expect(
        (
          await fixture.service.from("academy_subscriptions").insert({
            user_id: fixture.student.actor.userId,
            plan_id: "plus",
            cycle: "annual",
            status: "active",
            current_period_start: new Date().toISOString(),
            current_period_end: new Date(Date.now() + 86400000).toISOString(),
            monthly_live: 6,
            auto_renew: false,
          })
        ).error,
      ).toBeNull();
      responseMode = "plan";
      const conversation = await createSupportConversation(fixture.student, { lessonIds: [] });
      const sent = await sendSupportMessage(fixture.student, {
        conversationId: conversation.id,
        text: "Qual o meu plano registrado?",
        idempotencyKey: randomUUID(),
      });
      await runAiJob(sent.job.id);
      const answer = (await getSupportConversation(fixture.student, conversation.id)).messages.at(
        -1,
      )!;
      expect(answer.facts).toEqual([
        {
          section: "plans",
          value: {
            state: "available",
            data: [
              { id: "plus", title: "VYRON Pro", priceCents: null, currency: "BRL", active: true },
            ],
          },
        },
      ]);
      const config = await getAiConfig(fixture.admin);
      await saveAiConfig(fixture.admin, {
        expectedVersion: config.version,
        patch: { permissions: { ...config.permissions, read_plan: false } },
      });
      expect(
        (await getSupportConversation(fixture.student, conversation.id)).messages.at(-1)!.facts,
      ).toEqual([]);
    });
    it("keeps absent plan facts absent and redacts historical cards after permission is disabled", async () => {
      responseMode = "plan";
      const conversation = await createSupportConversation(fixture.student, { lessonIds: [] }),
        sent = await sendSupportMessage(fixture.student, {
          conversationId: conversation.id,
          text: "Qual o meu plano e preço?",
          idempotencyKey: randomUUID(),
        });
      await runAiJob(sent.job.id);
      const before = (await getSupportConversation(fixture.student, conversation.id)).messages.at(
        -1,
      )!;
      expect(before.facts).toEqual([
        { section: "plans", value: { state: "not_recorded", data: null } },
      ]);
      expect(before.text).not.toMatch(/R\$|grátis|gratuito/);
      const config = await getAiConfig(fixture.admin);
      await saveAiConfig(fixture.admin, {
        expectedVersion: config.version,
        patch: { permissions: { ...config.permissions, read_plan: false } },
      });
      expect(
        (await getSupportConversation(fixture.student, conversation.id)).messages.at(-1)!.facts,
      ).toEqual([]);
    });
    it("stops at five physical calls without persisting an unfinished tool loop", async () => {
      responseMode = "loop";
      const conversation = await createSupportConversation(fixture.student, { lessonIds: [] }),
        sent = await sendSupportMessage(fixture.student, {
          conversationId: conversation.id,
          text: "Verifique o plano",
          idempotencyKey: randomUUID(),
        });
      await expect(runAiJob(sent.job.id)).rejects.toMatchObject({ code: "INVALID_OUTPUT" });
      expect(prompts).toHaveLength(5);
      expect(
        (await getSupportConversation(fixture.student, conversation.id)).messages,
      ).toHaveLength(1);
    });
    it("authorizes and reserves the second physical call separately", async () => {
      const used = await fixture.service
        .from("ai_usage_reservations")
        .select("id", { count: "exact", head: true })
        .eq("actor_id", fixture.student.actor.userId)
        .neq("status", "released");
      const config = await getAiConfig(fixture.admin);
      await saveAiConfig(fixture.admin, {
        expectedVersion: config.version,
        patch: { limits: { ...config.limits, userDailyRequests: used.count! + 1 } },
      });
      responseMode = "plan";
      const conversation = await createSupportConversation(fixture.student, { lessonIds: [] }),
        sent = await sendSupportMessage(fixture.student, {
          conversationId: conversation.id,
          text: "Consulte o plano",
          idempotencyKey: randomUUID(),
        });
      await expect(runAiJob(sent.job.id)).rejects.toMatchObject({ code: "LIMIT_REACHED" });
      expect(prompts).toHaveLength(1);
    });
    it("uses only the latest twenty prior messages", async () => {
      const conversation = await createSupportConversation(fixture.student, { lessonIds: [] });
      let sent;
      for (let index = 0; index < 22; index++)
        sent = await sendSupportMessage(fixture.student, {
          conversationId: conversation.id,
          text: `__OLDER_${index}__`,
          idempotencyKey: randomUUID(),
        });
      await runAiJob(sent!.job.id);
      expect(prompts[0]).not.toContain("__OLDER_0__");
      expect(prompts[0]).toContain("__OLDER_1__");
      expect(prompts[0]).toContain("__OLDER_21__");
    }, 15000);
    it.each(["lesson", "material"] as const)(
      "searches authorized %s sources through a general assistant worker with a foreign course index",
      async (kind) => {
        const fixture = await supportFixture();
        const { requestContentIndex } = await import("@/lib/ai/retrieval.server");
        const { createMaterialUpload, requestMaterialExtraction, getLessonSources } =
          await import("@/lib/ai/materials.server");
        const foreign = await supportFixture();
        for (const current of [fixture, foreign]) {
          const bytes = new TextEncoder().encode(`Material sobre saldo ${current.lesson.id}`);
          const upload = await createMaterialUpload(current.teacher, {
            lessonId: current.lesson.id,
            mimeType: "text/plain",
            sizeBytes: bytes.length,
          });
          expect(
            (
              await current.teacher.supabase.storage
                .from("academy-materials")
                .uploadToSignedUrl(upload.path, upload.token, bytes, { contentType: "text/plain" })
            ).error,
          ).toBeNull();
          await runAiJob((await requestMaterialExtraction(current.teacher, upload.material.id)).id);
          await runAiJob(
            (
              await requestContentIndex(current.teacher, {
                courseId: current.lesson.courseId,
                embeddingConfigVersion: (await getAiConfig(current.admin)).version,
              })
            ).id,
          );
        }
        const sources = await getLessonSources(fixture.student, {
          courseId: fixture.lesson.courseId,
          lessonIds: [fixture.lesson.id],
        });
        const source = sources.find((row) =>
          kind === "material" ? !!row.materialId : !row.materialId,
        )!;
        references = [source.id];
        responseMode = kind;
        const conversation = await createSupportConversation(fixture.student, { lessonIds: [] });
        const sent = await sendSupportMessage(fixture.student, {
          conversationId: conversation.id,
          text: "Como planejar saldo?",
          idempotencyKey: randomUUID(),
        });
        await runAiJob(sent.job.id);
        const answer = (await getSupportConversation(fixture.student, conversation.id)).messages.at(
          -1,
        )!;
        expect(answer.sources).toEqual([
          expect.objectContaining({ referenceId: source.id, excerpt: source.text }),
        ]);
        expect(prompts.join(" ")).not.toContain(foreign.lesson.id);
        const { saveCatalogEntity } = await import("@/lib/academy/catalog.server");
        const row = (
          await fixture.service
            .from("academy_course_enrollments")
            .select("revision")
            .eq("id", fixture.enrollment.id)
            .single()
        ).data!;
        const suspended = await saveCatalogEntity(fixture.admin, {
          entity: "enrollment",
          expectedRevision: row.revision,
          record: { ...fixture.enrollment, status: "suspended" },
        });
        try {
          expect(
            (await getSupportConversation(fixture.student, conversation.id)).messages.at(-1)!
              .sources,
          ).toEqual([]);
        } finally {
          await saveCatalogEntity(fixture.admin, {
            entity: "enrollment",
            expectedRevision: "revision" in suspended ? suspended.revision : 0,
            record: { ...fixture.enrollment, status: "active" },
          });
        }
      },
      15000,
    );
    it("grounds a lesson response in the actual indexed source and removes it after enrollment suspension", async () => {
      const { requestContentIndex } = await import("@/lib/ai/retrieval.server");
      await runAiJob(
        (
          await requestContentIndex(fixture.teacher, {
            courseId: fixture.lesson.courseId,
            embeddingConfigVersion: (await getAiConfig(fixture.admin)).version,
          })
        ).id,
      );
      references = [
        lessonTextSource(fixture.lesson.id, fixture.lesson.version, "body", fixture.lesson.body)!
          .id,
      ];
      responseMode = "lesson";
      const conversation = await createSupportConversation(fixture.student, {
          courseId: fixture.lesson.courseId,
          lessonIds: [],
        }),
        sent = await sendSupportMessage(fixture.student, {
          conversationId: conversation.id,
          text: "Como planejar saldo?",
          idempotencyKey: randomUUID(),
        });
      await runAiJob(sent.job.id);
      const answer = (await getSupportConversation(fixture.student, conversation.id)).messages.at(
        -1,
      )!;
      expect(answer.sources[0]?.excerpt).toBe(fixture.lesson.body);
      const { saveCatalogEntity } = await import("@/lib/academy/catalog.server");
      const enrollment = await fixture.service
        .from("academy_course_enrollments")
        .select("revision")
        .eq("id", fixture.enrollment.id)
        .single();
      const suspended = await saveCatalogEntity(fixture.admin, {
        entity: "enrollment",
        expectedRevision: enrollment.data!.revision,
        record: { ...fixture.enrollment, status: "suspended" },
      });
      try {
        await expect(
          getSupportConversation(fixture.student, conversation.id),
        ).rejects.toMatchObject({ code: "FORBIDDEN" });
      } finally {
        await saveCatalogEntity(fixture.admin, {
          entity: "enrollment",
          expectedRevision: "revision" in suspended ? suspended.revision : 0,
          record: { ...fixture.enrollment, status: "active" },
        });
      }
    }, 15000);
  },
);
