import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { LegacyCatalog } from "@/components/vyron/academy/LegacyCatalog";
const mocks = vi.hoisted(() => ({ list: vi.fn(), record: vi.fn() }));
vi.mock("@/lib/academy/legacy-catalog.functions", () => ({
  getLegacyCatalogFn: mocks.list,
  getLegacyRecordFn: mocks.record,
  getLegacyRoomFn: vi.fn(),
}));
vi.mock("@/components/vyron/AuthProvider", () => ({
  useAccount: () => ({ account: { id: "student", roles: ["aluno"] } }),
}));
vi.mock("@/components/vyron/AppShell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
  Page: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, children }: { to: string; children: React.ReactNode }) => (
    <a href={to}>{children}</a>
  ),
}));
afterEach(cleanup);
it("keeps previous official content reachable and makes unavailable formats explicit", async () => {
  mocks.list.mockResolvedValue({
    ok: true,
    data: {
      items: [
        {
          id: "lesson",
          kind: "lessons",
          title: "Aula anterior",
          description: "Conteúdo oficial",
          version: "legacy:abc",
          needsRegularization: true,
        },
      ],
      nextCursor: null,
    },
  });
  mocks.record.mockResolvedValue({
    ok: true,
    data: {
      id: "lesson",
      kind: "lessons",
      title: "Aula anterior",
      body: "Texto anterior preservado.",
      transcript: null,
      videoUrl: null,
      url: null,
      completedAt: "2026-10-01T12:00:00Z",
      version: "legacy:abc",
      needsRegularization: true,
    },
  });
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <LegacyCatalog />
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Abrir Aula anterior" }));
  expect(await screen.findByText("Texto anterior preservado.")).toBeInTheDocument();
  expect(screen.getByText(/precisa de regularização pela administração/)).toBeInTheDocument();
  expect(screen.getByText(/Concluída em/)).toBeInTheDocument();
});
