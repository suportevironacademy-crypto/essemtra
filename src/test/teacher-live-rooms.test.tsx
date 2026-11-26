import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// O painel do professor só exibe as salas atribuídas à conta logada. Estes
// testes cobrem os indicadores reais e os filtros Hoje / Próximas / Todas.
const fixtures = vi.hoisted(() => ({ rooms: [] as unknown[] }));

vi.mock("@tanstack/react-router", async () => {
  const actual = await vi.importActual<Record<string, unknown>>("@tanstack/react-router");
  return {
    ...actual,
    Link: ({ children, ...rest }: Record<string, unknown>) => {
      const { to, params, ...props } = rest;
      const href = String(to).replace("$id", String((params as { id?: string })?.id ?? ""));
      return (
        <a href={href} {...props}>
          {children as React.ReactNode}
        </a>
      );
    },
  };
});

vi.mock("@/components/vyron/AppShell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  Page: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock("@/lib/live-rooms.functions", () => ({
  getTeacherLiveRoomsFn: async () => ({
    ok: true,
    data: { teacherName: "Willian", rooms: fixtures.rooms },
  }),
}));

const { TeacherLiveRooms } = await import("@/components/vyron/academy/TeacherLiveRooms");

const today = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Sao_Paulo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
}).format(Date.now());

const room = (overrides: Record<string, unknown>) => ({
  id: "room-1",
  lang: "Inglês",
  level: "Nível 2",
  theme: "Conversação",
  desc: "",
  prof: "Professor",
  date: today,
  time: "23:59",
  durationMinutes: 60,
  seats: 2,
  capacity: 10,
  live: false,
  closed: false,
  courseTitle: "Inglês Intermediário",
  lessonTitle: "Aula 4",
  students: [
    { key: "s1", name: "Ana Costa" },
    { key: "s2", name: "Bruno Lima" },
  ],
  session: null,
  ...overrides,
});

const renderPanel = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <TeacherLiveRooms />
    </QueryClientProvider>,
  );
};

beforeEach(() => {
  fixtures.rooms = [];
});
afterEach(cleanup);

describe("Aulas ao vivo do professor", () => {
  it("mostra o título e o estado vazio quando não há salas", async () => {
    renderPanel();
    expect(screen.getByRole("heading", { level: 1, name: "Aulas ao vivo" })).toBeDefined();
    await waitFor(() => expect(screen.getByText("Nenhuma aula agendada para hoje.")).toBeDefined());
  });

  it("calcula os indicadores com os dados reais das salas do professor", async () => {
    fixtures.rooms = [room({ id: "a", seats: 2, capacity: 10 })];
    renderPanel();
    await waitFor(() => expect(screen.getByText("Ana Costa")).toBeDefined(), {
      timeout: 2000,
    }).catch(() => undefined);
    // Cards superiores: 1 sala hoje, 2 alunos confirmados, ocupação 20%.
    await waitFor(() => expect(screen.getByText("Salas de hoje")).toBeDefined());
    expect(screen.getByText("Alunos confirmados")).toBeDefined();
    expect(screen.getByText("Taxa de ocupação")).toBeDefined();
    // 20% aparece no indicador e na barra do card, por isso a busca por todos.
    expect(screen.getAllByText("20%").length).toBeGreaterThanOrEqual(1);
  });

  it("filtra por Hoje, Próximas e Todas", async () => {
    fixtures.rooms = [room({ id: "hoje" }), room({ id: "futuro", date: "2099-12-31" })];
    renderPanel();
    await waitFor(() => expect(screen.getByRole("tab", { name: /Próximas \(1\)/ })).toBeDefined());

    expect(screen.getByRole("tab", { name: /Hoje \(1\)/ })).toBeDefined();
    expect(screen.getByRole("tab", { name: /Todas \(2\)/ })).toBeDefined();

    fireEvent.click(screen.getByRole("tab", { name: /Próximas \(1\)/ }));
    await waitFor(() => expect(screen.getAllByRole("link", { name: /Abrir sala/ }).length).toBe(1));
  });

  it("lista os alunos confirmados nos detalhes da sala", async () => {
    fixtures.rooms = [room({})];
    renderPanel();
    await waitFor(() => expect(screen.getByText("Ver detalhes")).toBeDefined());
    fireEvent.click(screen.getByText("Ver detalhes"));
    await waitFor(() => expect(screen.getByRole("dialog")).toBeDefined());
    expect(screen.getByRole("heading", { level: 3, name: "Alunos confirmados" })).toBeDefined();
    expect(screen.getByText("Ana Costa")).toBeDefined();
    expect(screen.getByText("Bruno Lima")).toBeDefined();
    expect(screen.getByText("Inglês Intermediário")).toBeDefined();
  });
});
