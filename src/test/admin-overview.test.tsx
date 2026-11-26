import { render, screen, cleanup } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Route } from "@/routes/_authenticated/admin.index";
const mocks = vi.hoisted(() => ({ overview: vi.fn() }));
vi.mock("@/lib/academy/catalog.functions", () => ({ getAcademyOverviewFn: mocks.overview }));
vi.mock("@/components/vyron/AuthProvider", () => ({
  useAccount: () => ({ account: { id: "admin", roles: ["admin"] } }),
}));
vi.mock("@/components/vyron/AppShell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
  Page: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: object) => ({ options }),
  Link: ({ to, children }: { to: string; children: React.ReactNode }) => (
    <a href={to}>{children}</a>
  ),
}));
afterEach(cleanup);
it("replaces fabricated online and financial figures with actual counts and explicitly unknown sources", async () => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
      unobserve() {}
    },
  );
  mocks.overview.mockResolvedValue({
    ok: true,
    data: { students: 2, teachers: 1, courses: 3, publishedLessons: 4, activeEnrollments: 2 },
  });
  const Component = Route.options.component as React.ComponentType;
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <Component />
    </QueryClientProvider>,
  );
  expect(screen.queryByText(/126 alunos e 6 professores online/)).not.toBeInTheDocument();
  expect(await screen.findByText("4 aulas publicadas")).toBeInTheDocument();
  expect(screen.getByText("Faturamento não registrado nesta fonte.")).toBeInTheDocument();
  expect(screen.getByText("Presença online não registrada.")).toBeInTheDocument();
  expect(mocks.overview).toHaveBeenCalledTimes(1);
});
