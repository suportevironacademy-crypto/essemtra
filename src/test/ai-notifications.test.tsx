import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AiActivityCenter, AiNotificationBell } from "@/components/vyron/ai/AiActivityCenter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
const mocks = vi.hoisted(() => ({ list: vi.fn(), mark: vi.fn(), recover: vi.fn() }));
vi.mock("@/lib/ai.functions", () => ({
  listAiActivityFn: mocks.list,
  markAiNotificationReadFn: mocks.mark,
  recoverPendingAiEventsFn: mocks.recover,
}));
vi.mock("@/components/vyron/AuthProvider", () => ({
  useAccount: () => ({ account: { id: "account-a", roles: ["professor"] } }),
}));
vi.mock("@/components/vyron/ai/AiJobStatus", () => ({
  AiJobStatus: ({ jobId }: { jobId: string }) => <p>Tarefa persistida {jobId}</p>,
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to, ...props }: { children: React.ReactNode; to: string }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
}));
const notification = {
  kind: "notification",
  id: "notice-a",
  createdAt: "2026-10-21T10:00:00Z",
  notification: {
    id: "notice-a",
    title: "Rascunho pronto para revisão",
    message: "Revise antes de publicar.",
    url: "/professor/avaliacoes?draftId=saved-draft",
    readAt: null,
  },
};
function mount(children: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{children}</QueryClientProvider>);
}
describe("persistent activity interface", () => {
  beforeEach(() => {
    mocks.list.mockReset().mockResolvedValue({
      ok: true,
      data: { items: [notification], nextCursor: null, unreadCount: 1 },
    });
    mocks.mark.mockReset().mockResolvedValue({ ok: true, data: null });
    mocks.recover.mockReset().mockResolvedValue({ ok: true, data: { resumed: [] } });
  });
  afterEach(cleanup);
  it("opens the saved result and persists read confirmation rather than counting callbacks", async () => {
    mount(<AiActivityCenter />);
    expect(await screen.findByText("Rascunho pronto para revisão")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Abrir resultado" })).toHaveAttribute(
      "href",
      notification.notification.url,
    );
    fireEvent.click(screen.getByRole("button", { name: "Marcar como lida" }));
    await waitFor(() => expect(mocks.mark).toHaveBeenCalledWith({ data: { id: "notice-a" } }));
    cleanup();
    mount(<AiActivityCenter />);
    expect(await screen.findByText("Rascunho pronto para revisão")).toBeInTheDocument();
    expect(mocks.mark).toHaveBeenCalledTimes(1);
  });
  it("uses the real aggregate for the header and never starts recovery from a header poll", async () => {
    mocks.list.mockResolvedValue({
      ok: true,
      data: { items: [], nextCursor: null, unreadCount: 7 },
    });
    mount(<AiNotificationBell />);
    expect(
      await screen.findByRole("link", { name: "Atividades e notificações: 7 não lidas" }),
    ).toBeInTheDocument();
    expect(mocks.recover).not.toHaveBeenCalled();
  });
  it("displays persisted jobs and handles an unavailable request without blocking navigation", async () => {
    mocks.list.mockResolvedValueOnce({
      ok: true,
      data: {
        items: [
          {
            kind: "job",
            id: "job-a",
            createdAt: notification.createdAt,
            job: { id: "job-a", operation: "generate_exam" },
          },
        ],
        nextCursor: null,
        unreadCount: 0,
      },
    });
    mount(<AiActivityCenter />);
    expect(await screen.findByText("Tarefa persistida job-a")).toBeInTheDocument();
    cleanup();
    mocks.list.mockRejectedValue(new Error("network"));
    mount(<AiActivityCenter />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível");
    expect(screen.getByRole("button", { name: "Atualizar atividades" })).toBeEnabled();
  });
});
