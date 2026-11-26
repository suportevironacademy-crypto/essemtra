import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PlatformAssistant } from "@/components/vyron/ai/PlatformAssistant";
import { AiSearchPage } from "@/components/vyron/ai/AiSearchPage";
import { SupportTickets } from "@/components/vyron/ai/SupportTickets";
import type { SupportMessage, SupportTicket } from "@/lib/support/contracts";
const mock = vi.hoisted(() => ({
  create: vi.fn(),
  get: vi.fn(),
  send: vi.fn(),
  tickets: vi.fn(),
  ticket: vi.fn(),
  handoff: vi.fn(),
  reply: vi.fn(),
  update: vi.fn(),
  search: vi.fn(),
  materials: vi.fn(),
  help: vi.fn(),
  article: vi.fn(),
  context: vi.fn(),
  conversations: vi.fn(),
  accountId: "10000000-0000-4000-8000-000000000001",
  roles: ["aluno"],
}));
vi.mock("@/lib/support.functions", () => ({
  createSupportConversationFn: mock.create,
  getSupportConversationFn: mock.get,
  sendSupportMessageFn: mock.send,
  listSupportTicketsFn: mock.tickets,
  getSupportTicketFn: mock.ticket,
  createSupportTicketFn: mock.handoff,
  replySupportTicketFn: mock.reply,
  updateSupportTicketFn: mock.update,
  searchHelpFn: mock.help,
  getHelpArticleFn: mock.article,
  getStudentContextFn: mock.context,
  listSupportConversationsFn: mock.conversations,
}));
vi.mock("@/lib/ai.functions", () => ({
  searchLessonsFn: mock.search,
  searchMaterialsFn: mock.materials,
}));
vi.mock("@/components/vyron/AuthProvider", () => ({
  useAccount: () => ({
    account: { id: mock.accountId, roles: mock.roles, profile: { display_name: "Aluno real" } },
    loading: false,
  }),
}));
vi.mock("@/components/vyron/AppShell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));
vi.mock("@/components/vyron/ai/AiJobStatus", () => ({
  AiJobStatus: ({ jobId }: { jobId: string | null }) =>
    jobId ? <p>Tarefa persistida {jobId}</p> : null,
}));
const conversationId = "90000000-0000-4000-8000-000000000001",
  userId = "90000000-0000-4000-8000-000000000002",
  answerId = "90000000-0000-4000-8000-000000000003",
  lessonId = "40000000-0000-4000-8000-000000000001",
  courseId = "20000000-0000-4000-8000-000000000001";
const conversation = () => ({
  id: conversationId,
  userId: mock.accountId,
  scope: { lessonIds: [] },
  createdAt: "2026-10-21T12:00:00Z",
});
const user = (): SupportMessage => ({
  id: userId,
  conversationId,
  sequence: 1,
  role: "user",
  text: "Preciso de ajuda real",
  replyToMessageId: null,
  sources: [],
  facts: [],
  actions: [],
  insufficient: false,
  offerHuman: false,
  createdAt: "2026-10-21T12:00:00Z",
});
const answer = (): SupportMessage => ({
  ...user(),
  id: answerId,
  sequence: 2,
  role: "assistant",
  text: "Texto oficial <img src=x onerror=alert(1)>",
  replyToMessageId: userId,
  sources: [
    {
      referenceId: "source-official",
      title: "Aula oficial",
      excerpt: "Trecho confirmado",
      url: `/aula/${lessonId}`,
      operation: "search_lessons",
      contentHash: "hash",
    },
  ],
  facts: [{ section: "plans", value: { state: "not_recorded", data: null } }],
  insufficient: false,
  offerHuman: true,
});
const ticket = (): SupportTicket => ({
  id: "91000000-0000-4000-8000-000000000001",
  protocol: "VYR-2026-00000001",
  userId: mock.accountId,
  conversationId,
  subject: "Ajuda no acesso",
  summary: "Ajuda no acesso",
  status: "open",
  revision: 1,
  sharedMessages: [user()],
  replies: [],
  createdAt: "2026-10-21T12:00:00Z",
  updatedAt: "2026-10-21T12:00:00Z",
});
beforeEach(() => {
  vi.clearAllMocks();
  mock.accountId = "10000000-0000-4000-8000-000000000001";
  mock.roles = ["aluno"];
  mock.create.mockResolvedValue({ ok: true, data: conversation() });
  mock.get.mockResolvedValue({
    ok: true,
    data: {
      conversation: conversation(),
      messages: [user(), answer()],
      nextBefore: null,
      jobs: [],
    },
  });
  mock.send.mockResolvedValue({
    ok: true,
    data: { message: user(), job: { id: "job-persisted" } },
  });
  mock.conversations.mockResolvedValue({ ok: true, data: { conversations: [], nextCursor: null } });
  mock.help.mockResolvedValue({ ok: true, data: [] });
  mock.tickets.mockResolvedValue({ ok: true, data: { tickets: [ticket()], nextCursor: null } });
  mock.ticket.mockResolvedValue({ ok: true, data: ticket() });
  mock.handoff.mockResolvedValue({ ok: true, data: ticket() });
  mock.search.mockResolvedValue({
    ok: true,
    data: [
      {
        lessonId,
        courseId,
        title: "Aula oficial",
        reason: "Trecho confirmado",
        sourceIds: ["source-official"],
        url: `/aula/${lessonId}`,
        score: 0.9,
      },
    ],
  });
});
afterEach(cleanup);
describe("grounded assistance interfaces", () => {
  it("restores a persisted conversation, escapes model text, shows a real source and keeps plan unknown", async () => {
    const first = render(<PlatformAssistant conversationId={conversationId} />);
    expect(await screen.findByText("Trecho confirmado")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Aula oficial" })).toHaveAttribute(
      "href",
      `/aula/${lessonId}`,
    );
    expect(screen.getByText(/Nenhum plano cadastrado/)).toBeInTheDocument();
    expect(screen.queryByText(/R\$ 0/)).not.toBeInTheDocument();
    expect(document.querySelector("img")).toBeNull();
    first.unmount();
    render(<PlatformAssistant conversationId={conversationId} />);
    expect(await screen.findByText("Preciso de ajuda real")).toBeInTheDocument();
  });
  it("preserves text and the same operation key after a send failure", async () => {
    mock.send.mockResolvedValueOnce({
      ok: false,
      code: "WORKER_UNAVAILABLE",
      message: "Envio não confirmado.",
    });
    render(<PlatformAssistant conversationId={conversationId} />);
    const input = await screen.findByLabelText("Sua mensagem");
    fireEvent.change(input, { target: { value: "Texto que não pode se perder" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar mensagem" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Envio não confirmado");
    expect(input).toHaveValue("Texto que não pode se perder");
    const key = mock.send.mock.calls[0]![0].data.idempotencyKey;
    fireEvent.click(screen.getByRole("button", { name: "Enviar mensagem" }));
    await waitFor(() => expect(mock.send).toHaveBeenCalledTimes(2));
    expect(mock.send.mock.calls[1]![0].data.idempotencyKey).toBe(key);
    expect(await screen.findByText(/Tarefa persistida/)).toBeInTheDocument();
  });
  it("creates a scoped conversation using only official IDs and persists its URL reference", async () => {
    const saved = vi.fn();
    render(
      <PlatformAssistant scope={{ courseId, lessonIds: [lessonId] }} onConversation={saved} />,
    );
    fireEvent.change(screen.getByLabelText("Sua mensagem"), {
      target: { value: "Preciso de ajuda" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Enviar mensagem" }));
    await waitFor(() =>
      expect(mock.create).toHaveBeenCalledWith({ data: { courseId, lessonIds: [lessonId] } }),
    );
    expect(saved).toHaveBeenCalledWith(conversationId);
    expect(JSON.stringify(mock.create.mock.calls)).not.toMatch(/answerKey|correctAnswer/);
  });
  it("requires explicit sharing confirmation and announces only a persisted protocol", async () => {
    let resolve!: (value: unknown) => void;
    mock.handoff.mockImplementation(
      () =>
        new Promise((r) => {
          resolve = r;
        }),
    );
    render(<PlatformAssistant conversationId={conversationId} />);
    fireEvent.click(await screen.findByRole("button", { name: "Solicitar atendimento humano" }));
    expect(mock.handoff).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Assunto do atendimento"), {
      target: { value: "Ajuda no acesso" },
    });
    fireEvent.click(screen.getByLabelText("Compartilhar mensagem 1"));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar abertura do chamado" }));
    expect(screen.queryByText(/VYR-2026/)).not.toBeInTheDocument();
    await waitFor(() => expect(mock.handoff).toHaveBeenCalledTimes(1));
    resolve({ ok: true, data: ticket() });
    expect(await screen.findByText(/VYR-2026-00000001/)).toBeInTheDocument();
    expect(mock.handoff.mock.calls[0]![0].data.selectedMessageIds).toEqual([userId]);
  });
  it("never invents a protocol on a persistence failure", async () => {
    mock.handoff.mockResolvedValue({
      ok: false,
      code: "WORKER_UNAVAILABLE",
      message: "Chamado não confirmado.",
    });
    render(<PlatformAssistant conversationId={conversationId} />);
    fireEvent.click(await screen.findByRole("button", { name: "Solicitar atendimento humano" }));
    fireEvent.change(screen.getByLabelText("Assunto do atendimento"), {
      target: { value: "Ajuda no acesso" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Confirmar abertura do chamado" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Chamado não confirmado");
    expect(screen.queryByText(/VYR-2026/)).not.toBeInTheDocument();
  });
  it("retains semantic search text on failure and renders only real result URLs", async () => {
    mock.search.mockResolvedValueOnce({
      ok: false,
      code: "INDEX_NOT_READY",
      message: "Índice ainda não disponível.",
    });
    render(<AiSearchPage role="aluno" />);
    const input = screen.getByLabelText("O que você quer aprender?");
    fireEvent.change(input, { target: { value: "Como planejar o saldo?" } });
    fireEvent.click(screen.getByRole("button", { name: "Buscar por significado" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Índice ainda não disponível");
    expect(input).toHaveValue("Como planejar o saldo?");
    fireEvent.click(screen.getByRole("button", { name: "Buscar por significado" }));
    expect(await screen.findByRole("link", { name: "Aula oficial" })).toHaveAttribute(
      "href",
      `/aula/${lessonId}`,
    );
  });
  it("discards prior account conversation state when the account changes", async () => {
    const mounted = render(<PlatformAssistant conversationId={conversationId} />);
    expect(await screen.findByText("Trecho confirmado")).toBeInTheDocument();
    mock.accountId = "10000000-0000-4000-8000-000000000002";
    mock.get.mockResolvedValue({
      ok: false,
      code: "NOT_FOUND",
      message: "Conversa não encontrada.",
    });
    mounted.rerender(<PlatformAssistant conversationId={conversationId} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Conversa não encontrada");
    expect(screen.queryByText("Trecho confirmado")).not.toBeInTheDocument();
  });
  it("shows administrative replies only after confirmation and preserves a conflicting reply", async () => {
    mock.roles = ["admin"];
    mock.reply.mockResolvedValue({
      ok: false,
      code: "CONFLICT",
      message: "Outra pessoa atualizou o atendimento.",
    });
    render(<SupportTickets role="admin" />);
    fireEvent.click(await screen.findByRole("button", { name: /Abrir VYR-2026-00000001/ }));
    const input = await screen.findByLabelText("Resposta ao solicitante");
    fireEvent.change(input, { target: { value: "Texto preservado" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar resposta na plataforma" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Outra pessoa");
    expect(input).toHaveValue("Texto preservado");
  });
});
