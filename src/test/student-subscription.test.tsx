import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { StudentSubscription, StudentPlans } from "@/components/vyron/academy/StudentSubscription";
const mocks = vi.hoisted(() => ({ read: vi.fn() }));
vi.mock("@/lib/academy/subscription.functions", () => ({ getStudentSubscriptionFn: mocks.read }));
vi.mock("@/components/vyron/AuthProvider", () => ({
  useAccount: () => ({ account: { id: "own-student" } }),
}));
vi.mock("@/components/vyron/AppShell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
  Page: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, children, ...props }: { to: string; children: React.ReactNode }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
}));
afterEach(cleanup);
const display = () =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <StudentSubscription />
    </QueryClientProvider>,
  );
it("shows the recorded plan and validity without inventing quota, unlimited benefits or renewal", async () => {
  mocks.read.mockResolvedValue({
    ok: true,
    data: {
      serverNow: "2026-10-24T12:00:00Z",
      enrollments: [
        {
          planId: "pro",
          status: "active",
          startsAt: "2026-10-01T12:00:00Z",
          endsAt: "2026-11-01T12:00:00Z",
        },
      ],
      plans: [
        {
          id: "pro",
          title: "VYRON Pro",
          description: "Benefício cadastrado pela administração.",
          priceCents: null,
          currency: "BRL",
        },
      ],
      liveUsage: null,
      renewal: null,
      paymentMethod: null,
    },
  });
  display();
  expect(await screen.findByRole("heading", { name: "VYRON Pro" })).toBeInTheDocument();
  expect(screen.getByText("8 dias restantes")).toBeInTheDocument();
  expect(screen.getByText("Uso mensal não informado")).toBeInTheDocument();
  expect(screen.queryByText(/0 de 8|ilimitadas|Plano anual|214 dias/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /Gerenciar assinatura/ }));
  expect(await screen.findByRole("dialog")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Consultar planos" })).toHaveAttribute("href", "/planos");
});
it("does not display a subscription or payment status after a failed lookup", async () => {
  mocks.read.mockResolvedValue({
    ok: false,
    message: "Não foi possível consultar sua assinatura.",
  });
  display();
  expect(await screen.findByText("Não foi possível consultar sua assinatura.")).toBeInTheDocument();
  expect(screen.queryByText("ASSINATURA ATIVA")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Tentar novamente" })).toBeInTheDocument();
});
const recorded = {
  serverNow: "2026-10-24T12:00:00Z",
  enrollments: [],
  plans: [],
  subscription: {
    planId: "plus",
    cycle: "annual",
    status: "active",
    currentPeriodStart: "2026-10-01T12:00:00Z",
    currentPeriodEnd: "2026-11-01T12:00:00Z",
    monthlyLive: 6,
    autoRenew: false,
  },
  catalogPlans: [
    {
      id: "plus",
      title: "VYRON Pro",
      description: "Evolua mais rápido",
      monthlyPriceCents: 8990,
      annualPriceCents: 98890,
      monthlyLive: 8,
      benefits: ["Benefício oficial do plano"],
      enabled: true,
      position: 2,
      featured: true,
      suggestedWeekly: 2,
      lessonMinutes: 50,
    },
  ],
  liveUsage: { month: "2026-10-01", reserved: 2, limit: 6, remaining: 4 },
  renewal: { autoRenew: false, periodEnd: "2026-11-01T12:00:00Z" },
  paymentMethod: null,
};
it("shows the official subscription cycle and stored quota instead of substituting the catalogue allowance", async () => {
  mocks.read.mockResolvedValue({ ok: true, data: recorded });
  display();
  expect(await screen.findByRole("heading", { name: "VYRON Pro" })).toBeInTheDocument();
  expect(screen.getByText("Plano anual")).toBeInTheDocument();
  expect(screen.getByText("2 de 6 aulas ao vivo reservadas")).toBeInTheDocument();
  expect(
    screen.getByText("Você ainda pode reservar 4 aulas ao vivo neste mês."),
  ).toBeInTheDocument();
  expect(screen.getByText("Benefício oficial do plano")).toBeInTheDocument();
  expect(screen.getByText("Renovação automática desativada")).toBeInTheDocument();
  expect(screen.getByText(/Valor no catálogo: R\$\s*988,90\/ano/)).toBeInTheDocument();
  expect(screen.queryByText("2 de 8 aulas ao vivo reservadas")).not.toBeInTheDocument();
});
it("does not report active access after the recorded period has expired", async () => {
  mocks.read.mockResolvedValue({
    ok: true,
    data: { ...recorded, serverNow: "2026-11-02T12:00:00Z" },
  });
  display();
  expect(await screen.findByText("ASSINATURA EXPIRADA")).toBeInTheDocument();
  expect(screen.queryByText("Seu acesso está ativo")).not.toBeInTheDocument();
});
it("lists the current published plan catalogue without starting a checkout", async () => {
  mocks.read.mockResolvedValue({ ok: true, data: recorded });
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <StudentPlans />
    </QueryClientProvider>,
  );
  expect(await screen.findByRole("heading", { name: "VYRON Pro" })).toBeInTheDocument();
  expect(screen.getByText("8 aulas ao vivo por mês")).toBeInTheDocument();
  expect(screen.getByText(/R\$\s*89,90\/mês/)).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: /Pagar|Comprar|Ativar teste/ }),
  ).not.toBeInTheDocument();
});
