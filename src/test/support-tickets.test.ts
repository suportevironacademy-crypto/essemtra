import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createSupportConversation,
  sendSupportMessage,
  getSupportConversation,
} from "@/lib/support/conversation.server";
import {
  createSupportTicket,
  getSupportTicket,
  listSupportTickets,
  replySupportTicket,
  updateSupportTicket,
} from "@/lib/support/tickets.server";
import { getAiConfig, saveAiConfig } from "@/lib/ai/config.server";
import { saveCatalogEntity } from "@/lib/academy/catalog.server";
import { supportFixture, configureSupportAi } from "./fixtures/ai-support-context";
import { getSupportSection } from "@/lib/ai/support-context.server";
vi.mock("@/lib/assessments/deadline-dispatch.server", () => ({
  dispatchAttemptDeadline: async () => `fixture-${randomUUID()}`,
}));
vi.mock("@/lib/ai/dispatch.server", () => ({
  dispatchAiWorkflow: async () => `fixture-ticket-${randomUUID()}`,
  aiWorkflowState: async () => "failed",
}));
describe.skipIf(!process.env["VYRON_TEST_DATABASE_URL"])("explicit human support handoff", () => {
  let fixture: Awaited<ReturnType<typeof supportFixture>>;
  beforeAll(async () => {
    fixture = await supportFixture();
  });
  beforeEach(async () => {
    await configureSupportAi(fixture.admin);
  });
  afterEach(async () => {
    const config = await getAiConfig(fixture.admin);
    await saveAiConfig(fixture.admin, {
      expectedVersion: config.version,
      patch: { enabled: false },
    });
  });
  const request = (conversationId: string, selectedMessageIds: string[] = []) => ({
    conversationId,
    subject: "Preciso de ajuda com acesso",
    selectedMessageIds,
    idempotencyKey: randomUUID(),
  });
  it("requires a user session and deduplicates concurrent confirmation with one committed protocol", async () => {
    const conversation = await createSupportConversation(fixture.student, { lessonIds: [] }),
      input = request(conversation.id);
    await expect(
      createSupportTicket(
        { ...fixture.student, execution: { mode: "worker", jobId: randomUUID() } },
        input,
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    const [first, repeated] = await Promise.all([
      createSupportTicket(fixture.student, input),
      createSupportTicket(fixture.student, input),
    ]);
    expect(first.id).toBe(repeated.id);
    expect(first.protocol).toBe(repeated.protocol);
    expect(first.protocol).toMatch(/^VYR-\d{4}-\d{8,}$/);
    expect((await getSupportTicket(fixture.student, first.id)).protocol).toBe(first.protocol);
    await expect(
      createSupportTicket(fixture.student, { ...input, subject: "Texto diferente" }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });
  it("shares only selected messages and never grants the administrator access to the conversation", async () => {
    const conversation = await createSupportConversation(fixture.student, { lessonIds: [] });
    const shared = await sendSupportMessage(fixture.student, {
      conversationId: conversation.id,
      text: "SHARED_TICKET_MESSAGE",
      idempotencyKey: randomUUID(),
    });
    await sendSupportMessage(fixture.student, {
      conversationId: conversation.id,
      text: "PRIVATE_UNSHARED_MESSAGE",
      idempotencyKey: randomUUID(),
    });
    const ticket = await createSupportTicket(
      fixture.student,
      request(conversation.id, [shared.message.id]),
    );
    const adminCopy = await getSupportTicket(fixture.admin, ticket.id);
    expect(adminCopy.sharedMessages.map((row) => row.id)).toEqual([shared.message.id]);
    expect(JSON.stringify(adminCopy)).not.toContain("PRIVATE_UNSHARED_MESSAGE");
    await expect(getSupportConversation(fixture.admin, conversation.id)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(getSupportTicket(fixture.teacher, ticket.id)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    expect(
      (await fixture.teacher.supabase.from("ai_support_tickets").select("id").eq("id", ticket.id))
        .data,
    ).toEqual([]);
    expect(
      (await listSupportTickets(fixture.student, { limit: 20 })).tickets.some(
        (row) => row.id === ticket.id,
      ),
    ).toBe(true);
  });
  it("rejects another conversation message and a revoked course scope", async () => {
    const first = await createSupportConversation(fixture.student, { lessonIds: [] }),
      other = await createSupportConversation(fixture.teacher, { lessonIds: [] });
    const foreignMessage = await sendSupportMessage(fixture.teacher, {
      conversationId: other.id,
      text: "FOREIGN_MESSAGE",
      idempotencyKey: randomUUID(),
    });
    await expect(
      createSupportTicket(fixture.student, request(first.id, [foreignMessage.message.id])),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    const scoped = await createSupportConversation(fixture.student, {
      courseId: fixture.lesson.courseId,
      lessonIds: [],
    });
    const current = await fixture.service
      .from("academy_course_enrollments")
      .select("revision")
      .eq("id", fixture.enrollment.id)
      .single();
    const suspended = await saveCatalogEntity(fixture.admin, {
      entity: "enrollment",
      expectedRevision: current.data!.revision,
      record: { ...fixture.enrollment, status: "suspended" },
    });
    try {
      await expect(createSupportTicket(fixture.student, request(scoped.id))).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
    } finally {
      await saveCatalogEntity(fixture.admin, {
        entity: "enrollment",
        expectedRevision: "revision" in suspended ? suspended.revision : 0,
        record: { ...fixture.enrollment, status: "active" },
      });
    }
  });
  it("allows confirmed human support with AI off and denies a disabled ticket tool", async () => {
    const conversation = await createSupportConversation(fixture.student, { lessonIds: [] }),
      config = await getAiConfig(fixture.admin);
    const off = await saveAiConfig(fixture.admin, {
      expectedVersion: config.version,
      patch: { enabled: false },
    });
    expect((await createSupportTicket(fixture.student, request(conversation.id))).status).toBe(
      "open",
    );
    await saveAiConfig(fixture.admin, {
      expectedVersion: off.version,
      patch: { permissions: { ...off.permissions, create_ticket: false } },
    });
    await expect(
      createSupportTicket(fixture.student, request(conversation.id)),
    ).rejects.toMatchObject({ code: "TOOL_DISABLED" });
  });
  it("uses CAS for administrative replies and state, with platform-only replies visible to requester", async () => {
    const conversation = await createSupportConversation(fixture.student, { lessonIds: [] }),
      ticket = await createSupportTicket(fixture.student, request(conversation.id));
    await expect(
      replySupportTicket(fixture.student, {
        ticketId: ticket.id,
        expectedRevision: ticket.revision,
        text: "Impersonação",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    const assigned = await updateSupportTicket(fixture.admin, {
      ticketId: ticket.id,
      expectedRevision: ticket.revision,
      status: "in_progress",
    });
    await expect(
      replySupportTicket(fixture.admin, {
        ticketId: ticket.id,
        expectedRevision: ticket.revision,
        text: "STALE_REPLY",
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    const replied = await replySupportTicket(fixture.admin, {
      ticketId: ticket.id,
      expectedRevision: assigned.revision,
      text: "Resposta real disponível na plataforma.",
    });
    expect((await getSupportTicket(fixture.student, ticket.id)).replies.at(-1)?.text).toBe(
      "Resposta real disponível na plataforma.",
    );
    expect(
      (
        await updateSupportTicket(fixture.admin, {
          ticketId: ticket.id,
          expectedRevision: replied.revision,
          status: "resolved",
        })
      ).status,
    ).toBe("resolved");
  });
  it("filters revoked context permissions before sharing an assistant message", async () => {
    await fixture.release();
    const conversation = await createSupportConversation(fixture.student, { lessonIds: [] }),
      sent = await sendSupportMessage(fixture.student, {
        conversationId: conversation.id,
        text: "Minha nota liberada",
        idempotencyKey: randomUUID(),
      });
    const claimed = await fixture.service.rpc("ai_claim_job", { p_id: sent.job.id });
    expect(claimed.error).toBeNull();
    const token = (claimed.data as { token: string }).token,
      grade = await getSupportSection(fixture.student, "grades");
    const stored = await fixture.service.rpc("ai_persist_support_answer", {
      p_actor: fixture.student.actor.userId,
      p_conversation: conversation.id,
      p_target: sent.message.id,
      p_job: sent.job.id,
      p_token: token,
      p_answer: {
        sources: [],
        facts: [{ section: "grades", value: grade }],
        actions: [],
        insufficient: false,
        offerHuman: true,
      },
    });
    expect(stored.error).toBeNull();
    const config = await getAiConfig(fixture.admin);
    await saveAiConfig(fixture.admin, {
      expectedVersion: config.version,
      patch: { permissions: { ...config.permissions, read_grades: false } },
    });
    const ticket = await createSupportTicket(
      fixture.student,
      request(conversation.id, [stored.data as string]),
    );
    expect(ticket.sharedMessages[0]!.facts).toEqual([]);
    expect(JSON.stringify(await getSupportTicket(fixture.admin, ticket.id))).not.toContain(
      "PRIVATE_GRADE_FEEDBACK_SENTINEL",
    );
  });
  it("does not return a protocol when the transaction fails, and retries the same confirmation safely", async () => {
    const conversation = await createSupportConversation(fixture.student, { lessonIds: [] }),
      input = request(conversation.id),
      databaseUrl = process.env["VYRON_TEST_DATABASE_URL"]!;
    if (!["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl).hostname))
      throw Error("Fault injection requires the isolated local database.");
    const db = new Client({ connectionString: databaseUrl });
    await db.connect();
    try {
      await db.query(
        `create function public.fixture_ticket_failure() returns trigger language plpgsql as $$ begin if new.conversation_id='${conversation.id}'::uuid then raise exception 'fixture persistence failure'; end if; return new; end $$; create trigger fixture_ticket_failure before insert on public.ai_support_tickets for each row execute function public.fixture_ticket_failure()`,
      );
      await expect(createSupportTicket(fixture.student, input)).rejects.toMatchObject({
        code: "WORKER_UNAVAILABLE",
      });
      expect(
        (
          await fixture.service
            .from("ai_support_tickets")
            .select("id")
            .eq("conversation_id", conversation.id)
        ).data,
      ).toEqual([]);
    } finally {
      await db.query(
        "drop trigger if exists fixture_ticket_failure on public.ai_support_tickets; drop function if exists public.fixture_ticket_failure()",
      );
      await db.end();
    }
    expect((await createSupportTicket(fixture.student, input)).protocol).toMatch(/^VYR-/);
  });
});
