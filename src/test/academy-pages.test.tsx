import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CatalogPage, LessonDetails } from "@/lib/academy/contracts";
import { CatalogAdmin } from "@/components/vyron/academy/CatalogAdmin";
import { LessonEditor } from "@/components/vyron/academy/LessonEditor";
import { EnrollmentManager } from "@/components/vyron/academy/EnrollmentManager";
import { PlanManager } from "@/components/vyron/academy/PlanManager";
import { LessonPage } from "@/components/vyron/academy/StudentCatalog";

const ids = {
  course: "20000000-0000-4000-8000-000000000001",
  module: "30000000-0000-4000-8000-000000000001",
  lesson: "40000000-0000-4000-8000-000000000001",
  student: "10000000-0000-4000-8000-000000000001",
  teacher: "10000000-0000-4000-8000-000000000003",
  plan: "50000000-0000-4000-8000-000000000001",
};
const mock = vi.hoisted(() => ({
  save: vi.fn(),
  lesson: vi.fn(),
  complete: vi.fn(),
  people: vi.fn(),
  refresh: vi.fn(),
  page: null as CatalogPage | null,
  success: vi.fn(),
}));
vi.mock("@/hooks/useAcademyCatalog", () => ({
  useAcademyCatalog: () => ({
    data: mock.page,
    loading: false,
    error: null,
    refresh: mock.refresh,
  }),
}));
vi.mock("@/lib/academy/catalog.functions", () => ({
  saveCatalogEntityFn: mock.save,
  getLessonFn: mock.lesson,
  completeLessonFn: mock.complete,
  getAcademyPeopleFn: mock.people,
  setTeacherRoleFn: vi.fn(),
}));
vi.mock("@/components/vyron/AuthProvider", () => ({
  useAccount: () => ({ account: { id: "10000000-0000-4000-8000-000000000005", roles: ["admin"] } }),
}));
vi.mock("@/components/vyron/AppShell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
  Page: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
}));
vi.mock("sonner", () => ({ toast: { success: mock.success, error: vi.fn() } }));
const lesson: LessonDetails = {
  id: ids.lesson,
  courseId: ids.course,
  moduleId: ids.module,
  classId: null,
  teacherUserId: ids.teacher,
  kind: "recorded",
  title: "Aula oficial",
  body: "Texto oficial confirmado no banco.",
  transcript: "",
  videoUrl: null,
  version: 1,
  status: "published",
  startsAt: null,
  endedAt: null,
  roomId: null,
  position: 0,
};
const page = (): CatalogPage => ({
  courses: [
    {
      id: ids.course,
      slug: "curso-oficial",
      title: "Curso oficial",
      language: "Inglês",
      level: "A1",
      description: "Descrição oficial",
      status: "published",
      revision: 1,
    },
  ],
  modules: [
    { id: ids.module, courseId: ids.course, title: "Módulo oficial", position: 0, revision: 1 },
  ],
  lessons: [lesson],
  materials: [],
  classes: [],
  assignments: [],
  enrollments: [],
  plans: [
    {
      id: ids.plan,
      title: "Plano oficial",
      description: "",
      priceCents: null,
      currency: "BRL",
      active: true,
      revision: 1,
    },
  ],
  progress: [],
  nextCursor: null,
});
afterEach(cleanup);
beforeEach(() => {
  vi.clearAllMocks();
  mock.page = page();
  mock.people.mockImplementation(async ({ data }: { data: { role: string } }) => ({
    ok: true,
    data: [
      {
        userId: data.role === "aluno" ? ids.student : ids.teacher,
        displayName: data.role === "aluno" ? "Aluno oficial" : "Professor oficial",
        roles: [data.role],
      },
    ],
  }));
});

describe("official academy pages", () => {
  it("creates a draft course with canonical fields and waits for confirmation", async () => {
    mock.save.mockResolvedValue({ ok: true, data: page().courses[0] });
    render(<CatalogAdmin role="admin" />);
    fireEvent.click(screen.getByRole("button", { name: "Novo curso" }));
    fireEvent.change(screen.getByLabelText("Título do curso"), {
      target: { value: "Novo curso oficial" },
    });
    fireEvent.change(screen.getByLabelText("Endereço do curso"), {
      target: { value: "novo-curso-oficial" },
    });
    fireEvent.change(screen.getByLabelText("Idioma do curso"), { target: { value: "Inglês" } });
    fireEvent.change(screen.getByLabelText("Nível do curso"), { target: { value: "A1" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar curso" }));
    await waitFor(() =>
      expect(mock.save).toHaveBeenCalledWith({
        data: expect.objectContaining({
          entity: "course",
          expectedRevision: 0,
          record: expect.objectContaining({
            title: "Novo curso oficial",
            slug: "novo-curso-oficial",
            status: "draft",
          }),
        }),
      }),
    );
    expect(mock.success).toHaveBeenCalled();
  });
  it("keeps official lesson text on a concurrency conflict and requests reload", async () => {
    mock.save.mockResolvedValue({
      ok: false,
      code: "CONFLICT",
      message: "Este cadastro mudou em outra sessão. Recarregue antes de salvar.",
    });
    render(
      <LessonEditor
        lesson={lesson}
        courseId={ids.course}
        modules={page().modules}
        classes={[]}
        onSaved={vi.fn()}
      />,
    );
    fireEvent.change(screen.getByLabelText("Texto oficial da aula"), {
      target: { value: "Texto ainda não salvo." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Salvar aula" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Recarregue");
    expect(screen.getByLabelText("Texto oficial da aula")).toHaveValue("Texto ainda não salvo.");
    expect(mock.success).not.toHaveBeenCalled();
  });
  it("does not assign an administrator as the teaching owner of a new lesson", async () => {
    mock.save.mockResolvedValue({ ok: true, data: lesson });
    render(
      <LessonEditor
        courseId={ids.course}
        modules={page().modules}
        classes={[]}
        onSaved={vi.fn()}
      />,
    );
    fireEvent.change(screen.getByLabelText("Título da aula"), {
      target: { value: "Nova aula oficial" },
    });
    fireEvent.change(screen.getByLabelText("Texto oficial da aula"), {
      target: { value: "Conteúdo oficial." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Salvar aula" }));
    await waitFor(() => expect(mock.save).toHaveBeenCalled());
    expect(mock.save.mock.calls[0]?.[0].data.record.teacherUserId).toBeNull();
  });
  it("links a student and a plan using UUIDs", async () => {
    mock.save.mockResolvedValue({ ok: true, data: { id: "70000000-0000-4000-8000-000000000001" } });
    render(<EnrollmentManager courseId={ids.course} catalog={page()} onSaved={vi.fn()} />);
    await screen.findByRole("option", { name: /Aluno oficial/ });
    fireEvent.change(screen.getByLabelText("Aluno"), { target: { value: ids.student } });
    fireEvent.change(screen.getByLabelText("Plano da matrícula"), { target: { value: ids.plan } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar matrícula" }));
    await waitFor(() =>
      expect(mock.save).toHaveBeenCalledWith({
        data: expect.objectContaining({
          entity: "enrollment",
          record: expect.objectContaining({
            studentUserId: ids.student,
            courseId: ids.course,
            planId: ids.plan,
            status: "active",
          }),
        }),
      }),
    );
  });
  it("preserves an unknown plan price instead of saving it as zero", async () => {
    mock.save.mockResolvedValue({ ok: true, data: page().plans[0] });
    render(<PlanManager />);
    fireEvent.click(screen.getByRole("button", { name: "Novo plano" }));
    fireEvent.change(screen.getByLabelText("Título do plano"), {
      target: { value: "Plano sem preço cadastrado" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Salvar plano" }));
    await waitFor(() =>
      expect(mock.save).toHaveBeenCalledWith({
        data: expect.objectContaining({
          entity: "plan",
          record: expect.objectContaining({ priceCents: null }),
        }),
      }),
    );
  });
  it("renders official text without a fake player and confirms persisted completion", async () => {
    mock.lesson.mockResolvedValue({ ok: true, data: lesson });
    mock.complete.mockImplementation(async () => {
      const progress = {
        userId: "10000000-0000-4000-8000-000000000005",
        lessonId: ids.lesson,
        version: 1,
        startedAt: new Date().toISOString(),
        completedAt: new Date().toISOString(),
      };
      mock.page = { ...page(), progress: [progress] };
      return { ok: true, data: progress };
    });
    const first = render(<LessonPage lessonId={ids.lesson} />);
    await screen.findByText("Texto oficial confirmado no banco.");
    const help = new URL(
      screen.getByRole("link", { name: "Preciso de ajuda" }).getAttribute("href")!,
      "http://localhost",
    );
    expect(help.pathname).toBe("/assistente");
    expect([...help.searchParams.keys()].sort()).toEqual(["courseId", "lessonId"]);
    expect(help.searchParams.get("lessonId")).toBe(ids.lesson);
    expect(document.querySelector("video")).toBeNull();
    expect(screen.queryByRole("button", { name: /Reproduzir/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Concluir aula" }));
    await screen.findByText("Aula concluída");
    first.unmount();
    render(<LessonPage lessonId={ids.lesson} />);
    expect(await screen.findByText("Aula concluída")).toBeInTheDocument();
  });
  it("does not render lesson content for a suspended account", async () => {
    mock.lesson.mockResolvedValue({
      ok: false,
      code: "FORBIDDEN",
      message: "Você não tem acesso a este conteúdo.",
    });
    render(<LessonPage lessonId={ids.lesson} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Você não tem acesso");
    expect(screen.queryByText(lesson.body)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Concluir aula" })).not.toBeInTheDocument();
  });
});
