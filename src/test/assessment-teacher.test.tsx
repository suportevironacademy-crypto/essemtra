import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AiJob } from "@/lib/ai/contracts";
import type { CatalogPage } from "@/lib/academy/contracts";
import { AssessmentGenerationForm } from "@/components/vyron/ai/AssessmentGenerationForm";
import { GradeReviewPanel } from "@/components/vyron/ai/GradeReviewPanel";
import { AssessmentPublicationForm } from "@/components/vyron/ai/AssessmentPublicationForm";
import { AssessmentWorkspace } from "@/components/vyron/AssessmentWorkspace";
import { draftFixture } from "./fixtures/ai-assessments";
import { fixtureIds as ids } from "./fixtures/ai-foundation";
const mock = vi.hoisted(() => ({
  generate: vi.fn(),
  load: vi.fn(),
  save: vi.fn(),
  publish: vi.fn(),
  publication: vi.fn(),
  library: vi.fn(),
  attempts: vi.fn(),
  sources: vi.fn(),
  roster: vi.fn(),
  context: vi.fn(),
  release: vi.fn(),
  analyze: vi.fn(),
  success: vi.fn(),
  job: null as AiJob | null,
  page: null as CatalogPage | null,
  followed: vi.fn(),
}));
vi.mock("@/hooks/useAcademyCatalog", () => ({
  useAcademyCatalog: () => ({ data: mock.page, loading: false, error: null, refresh: vi.fn() }),
}));
vi.mock("@/hooks/useAiJob", () => ({
  useAiJob: (id: string | null) => {
    mock.followed(id);
    return { job: id ? mock.job : null, error: null, update: vi.fn(), retry: vi.fn() };
  },
}));
vi.mock("@/components/vyron/AuthProvider", () => ({
  useAccount: () => ({
    account: {
      id: "10000000-0000-4000-8000-000000000003",
      roles: ["professor"],
      profile: { display_name: "Professora da conta" },
    },
    loading: false,
  }),
}));
vi.mock("@/lib/assessments.functions", () => ({
  requestAssessmentGenerationFn: mock.generate,
  getTeacherAssessmentFn: mock.load,
  saveAssessmentDraftFn: mock.save,
  publishAssessmentFn: mock.publish,
  getTeacherPublicationFn: mock.publication,
  listTeacherAssessmentsFn: mock.library,
  getTeacherAssessmentAttemptsFn: mock.attempts,
  getGenerationSourcesFn: mock.sources,
  getTeacherGradingContextFn: mock.context,
  releaseAssessmentGradeFn: mock.release,
  requestAttemptAnalysisFn: mock.analyze,
}));
vi.mock("@/lib/academy/catalog.functions", () => ({ getCourseRosterFn: mock.roster }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
}));
vi.mock("sonner", () => ({ toast: { success: mock.success, error: vi.fn() } }));
const job = (): AiJob => ({
  id: "80000000-0000-4000-8000-000000000001",
  actorId: ids.teacher,
  operation: "generate_exam",
  scope: { courseId: ids.courseA, lessonIds: [ids.lessonA] },
  status: "queued",
  configVersion: 1,
  progress: 0,
  attemptCount: 0,
  resultRef: null,
  runId: "run-fixture",
  errorCode: null,
  createdAt: "2026-10-21T00:00:00Z",
  finishedAt: null,
});
beforeEach(() => {
  vi.clearAllMocks();
  mock.job = null;
  mock.page = {
    courses: [
      {
        id: ids.courseA,
        slug: "curso-a",
        title: "Curso oficial",
        language: "Inglês",
        level: "A1",
        description: "",
        status: "published",
        revision: 1,
      },
    ],
    modules: [
      { id: ids.moduleA, courseId: ids.courseA, title: "Módulo oficial", position: 0, revision: 1 },
    ],
    lessons: [
      {
        id: ids.lessonA,
        courseId: ids.courseA,
        moduleId: ids.moduleA,
        classId: null,
        teacherUserId: ids.teacher,
        kind: "recorded",
        title: "Aula oficial",
        body: "Official source A",
        transcript: "",
        videoUrl: null,
        version: 1,
        status: "published",
        startsAt: null,
        endedAt: null,
        roomId: null,
        position: 0,
      },
    ],
    materials: [],
    classes: [],
    assignments: [],
    enrollments: [],
    plans: [],
    progress: [],
    nextCursor: null,
  };
  mock.library.mockResolvedValue({ ok: true, data: { drafts: [], jobs: [], nextCursor: null } });
  mock.attempts.mockResolvedValue({ ok: true, data: { attempts: [], nextCursor: null } });
  mock.sources.mockResolvedValue({ ok: true, data: draftFixture().sources });
  mock.roster.mockResolvedValue({
    ok: true,
    data: { people: [{ userId: ids.studentA, displayName: "Aluno A" }], nextCursor: null },
  });
  mock.generate.mockResolvedValue({ ok: true, data: job() });
  mock.publication.mockResolvedValue({ ok: true, data: null });
});
afterEach(cleanup);
describe("teacher assessment workspace", () => {
  it("selects Course -> Module -> Lessons, validates all four types and sends typed rules/distribution", async () => {
    const onJob = vi.fn();
    render(<AssessmentGenerationForm onJob={onJob} />);
    fireEvent.change(screen.getByRole("combobox", { name: /^Curso/ }), {
      target: { value: ids.courseA },
    });
    fireEvent.change(screen.getByRole("combobox", { name: /^Módulo/ }), {
      target: { value: ids.moduleA },
    });
    fireEvent.click(screen.getByRole("checkbox", { name: "Aula oficial" }));
    for (const label of ["Múltipla escolha", "Verdadeiro ou falso", "Resposta curta", "Discursiva"])
      expect(screen.getByRole("option", { name: label })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Quantidade de questões"), { target: { value: "2" } });
    fireEvent.change(screen.getByRole("combobox", { name: "Tipo da distribuição 1" }), {
      target: { value: "essay" },
    });
    fireEvent.click(screen.getByRole("checkbox", { name: "Permitir consulta" }));
    fireEvent.click(screen.getByRole("button", { name: "Gerar rascunho com IA" }));
    await waitFor(() =>
      expect(mock.generate).toHaveBeenCalledWith({
        data: expect.objectContaining({
          count: 2,
          scope: { courseId: ids.courseA, lessonIds: [ids.lessonA] },
          distribution: [expect.objectContaining({ kind: "essay", count: 2 })],
          rules: expect.objectContaining({ allowConsultation: true, maxScore: 10 }),
        }),
      }),
    );
    expect(onJob).toHaveBeenCalledWith(expect.objectContaining({ id: job().id }));
  });
  it("rejects invalid publication and keeps the private edit available", async () => {
    const draft = { ...draftFixture(), revision: 1 };
    mock.load.mockResolvedValue({ ok: true, data: draft });
    render(<AssessmentWorkspace initial={{ draftId: draft.id }} />);
    const question = await screen.findByLabelText("Enunciado");
    fireEvent.change(question, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Publicar avaliação" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/questões|campos|fontes/i);
    expect(mock.publish).not.toHaveBeenCalled();
    expect(question).toHaveValue("");
    expect(screen.getByText("Professora da conta")).toBeInTheDocument();
    expect(screen.queryByText("Prof. Carlos Mendes")).not.toBeInTheDocument();
  });
  it("keeps local question edits when a confirmed draft save conflicts", async () => {
    const draft = { ...draftFixture(), revision: 1 };
    mock.load.mockResolvedValue({ ok: true, data: draft });
    mock.save.mockResolvedValue({
      ok: false,
      code: "CONFLICT",
      message: "A avaliação mudou em outra sessão.",
    });
    render(<AssessmentWorkspace initial={{ draftId: draft.id }} />);
    const question = await screen.findByLabelText("Enunciado");
    fireEvent.change(question, { target: { value: "Minha alteração preservada" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar rascunho" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("outra sessão");
    expect(question).toHaveValue("Minha alteração preservada");
    expect(mock.success).not.toHaveBeenCalled();
  });
  it("uses the newly selected scope for manual authoring while another draft is open", async () => {
    const draft = { ...draftFixture(), revision: 1 };
    mock.load.mockResolvedValue({ ok: true, data: draft });
    mock.page!.courses.push({
      ...mock.page!.courses[0]!,
      id: ids.courseB,
      slug: "curso-b",
      title: "Outro curso oficial",
    });
    mock.page!.modules.push({
      ...mock.page!.modules[0]!,
      id: ids.moduleB,
      courseId: ids.courseB,
      title: "Outro módulo oficial",
    });
    mock.page!.lessons.push({
      ...mock.page!.lessons[0]!,
      id: ids.lessonB,
      courseId: ids.courseB,
      moduleId: ids.moduleB,
      title: "Outra aula oficial",
    });
    mock.sources.mockResolvedValue({
      ok: true,
      data: [
        {
          ...draft.sources[0]!,
          id: draft.sources[0]!.id.replace(ids.lessonA, ids.lessonB),
          lessonId: ids.lessonB,
        },
      ],
    });
    render(<AssessmentWorkspace initial={{ draftId: draft.id }} />);
    await screen.findByLabelText("Enunciado");
    fireEvent.click(screen.getByRole("button", { name: "Geração" }));
    fireEvent.change(screen.getByRole("combobox", { name: "Curso" }), {
      target: { value: ids.courseB },
    });
    fireEvent.change(screen.getByRole("combobox", { name: "Módulo" }), {
      target: { value: ids.moduleB },
    });
    fireEvent.click(screen.getByRole("checkbox", { name: "Outra aula oficial" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Criar avaliação manual com estas fontes" }),
    );
    await waitFor(() =>
      expect(mock.sources).toHaveBeenCalledWith({
        data: { courseId: ids.courseB, lessonIds: [ids.lessonB] },
      }),
    );
  });
  it("recovers a persisted generation after navigating away and returning", async () => {
    mock.job = job();
    mock.library.mockResolvedValue({
      ok: true,
      data: {
        drafts: [],
        jobs: [{ job: job(), draftId: null, attemptId: null }],
        nextCursor: null,
      },
    });
    const first = render(<AssessmentWorkspace />);
    await screen.findByText("Na fila");
    expect(mock.followed).toHaveBeenCalledWith(job().id);
    first.unmount();
    render(<AssessmentWorkspace />);
    expect(await screen.findByText("Na fila")).toBeInTheDocument();
    expect(mock.generate).not.toHaveBeenCalled();
  });
  it("preserves unsaved edits before creating a different manual assessment", async () => {
    const draft = { ...draftFixture(), revision: 1 };
    mock.load.mockResolvedValue({ ok: true, data: draft });
    render(<AssessmentWorkspace initial={{ draftId: draft.id }} />);
    fireEvent.change(await screen.findByLabelText("Enunciado"), {
      target: { value: "Minha questão ainda não salva" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Geração" }));
    fireEvent.change(screen.getByRole("combobox", { name: "Curso" }), {
      target: { value: ids.courseA },
    });
    fireEvent.change(screen.getByRole("combobox", { name: "Módulo" }), {
      target: { value: ids.moduleA },
    });
    fireEvent.click(screen.getByRole("checkbox", { name: "Aula oficial" }));
    expect(
      screen.getByRole("button", { name: "Criar avaliação manual com estas fontes" }),
    ).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Edição" }));
    expect(screen.getByLabelText("Enunciado")).toHaveValue("Minha questão ainda não salva");
  });
  it("opens the persisted new draft when regenerating a question from a published assessment", async () => {
    const published = { ...draftFixture(), revision: 2, state: "published" as const },
      nextId = "80000000-0000-4000-8000-000000000002";
    const revised = {
      ...published,
      id: nextId,
      revision: 1,
      state: "draft" as const,
      questions: [{ ...published.questions[0]!, q: "Questão regenerada persistida" }],
    };
    mock.load.mockImplementation(async ({ data }: { data: { id: string } }) => ({
      ok: true,
      data: data.id === nextId ? revised : published,
    }));
    mock.job = {
      ...job(),
      status: "succeeded",
      progress: 100,
      attemptCount: 1,
      resultRef: `assessment:${nextId}`,
      finishedAt: "2026-10-21T00:01:00Z",
    };
    render(<AssessmentWorkspace initial={{ draftId: published.id }} />);
    await screen.findByLabelText("Enunciado");
    fireEvent.click(screen.getByRole("button", { name: "Regenerar questão" }));
    fireEvent.click(screen.getByRole("button", { name: "Gerar rascunho com IA" }));
    await waitFor(() =>
      expect(mock.generate).toHaveBeenCalledWith({
        data: expect.objectContaining({
          action: "regenerate_question",
          draftId: published.id,
          expectedDraftRevision: 2,
          questionId: published.questions[0]!.id,
          count: 1,
        }),
      }),
    );
    await waitFor(() =>
      expect(screen.getByLabelText("Enunciado")).toHaveValue("Questão regenerada persistida"),
    );
    expect(published.questions[0]?.q).toBe("Qual fonte é oficial?");
  });
  it("waits for confirmed grade release and preserves human input when it fails", async () => {
    const d = draftFixture(),
      attemptId = "80000000-0000-4000-8000-000000000003",
      versionId = "80000000-0000-4000-8000-000000000004";
    mock.context.mockResolvedValue({
      ok: true,
      data: {
        attempt: {
          id: attemptId,
          versionId,
          seq: 1,
          revision: 3,
          responses: { [d.questions[0]!.id]: "Official source A" },
          startedAt: "2026-10-21T00:00:00Z",
          deadlineAt: "2026-10-21T00:30:00Z",
          finishedAt: "2026-10-21T00:10:00Z",
          status: "submitted",
          answered: 1,
          unanswered: 0,
          serverNow: "2026-10-21T01:00:00Z",
          releasedResult: null,
        },
        assessment: {
          id: versionId,
          versionId,
          draftId: d.id,
          version: 1,
          courseId: d.courseId,
          classId: null,
          lessonIds: d.lessonIds,
          title: d.title,
          instructions: d.instructions,
          kind: d.kind,
          rules: d.rules,
          audience: { availableAt: "2020-01-01T00:00:00Z", dueAt: null, releaseRule: "scheduled" },
          questions: d.questions.map(
            ({ answerKey: _, difficulty: _d, topic: _t, sourceIds: _s, ...publicQuestion }) =>
              publicQuestion,
          ),
          createdAt: "2026-10-21T00:00:00Z",
        },
        questions: d.questions,
        sources: d.sources,
        proposals: [],
        objective: {
          earned: 3,
          totalPoints: 3,
          answered: 1,
          unanswered: 0,
          items: [
            { questionId: d.questions[0]!.id, awardedPoints: 3, maxPoints: 3, correct: true },
          ],
        },
      },
    });
    let resolve!: (result: unknown) => void;
    mock.release.mockImplementation(
      () =>
        new Promise((r) => {
          resolve = r;
        }),
    );
    render(<GradeReviewPanel attemptId={attemptId} />);
    const comment = await screen.findByLabelText("Comentário para o aluno");
    fireEvent.change(comment, { target: { value: "Comentário preservado" } });
    fireEvent.click(screen.getByRole("button", { name: "Liberar nota ao aluno" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar liberação" }));
    await waitFor(() => expect(mock.release).toHaveBeenCalledTimes(1));
    expect(mock.success).not.toHaveBeenCalled();
    resolve({ ok: false, code: "CONFLICT", message: "A revisão mudou. Recarregue." });
    expect(await screen.findByRole("alert")).toHaveTextContent("A revisão mudou");
    expect(comment).toHaveValue("Comentário preservado");
    expect(mock.success).not.toHaveBeenCalled();
  });
  it("publishes only selected real account recipients and waits for confirmation", async () => {
    const draft = { ...draftFixture(), revision: 1 },
      onPublished = vi.fn();
    mock.page!.enrollments = [
      {
        id: "80000000-0000-4000-8000-000000000010",
        studentUserId: ids.studentA,
        courseId: ids.courseA,
        classId: null,
        planId: null,
        status: "active",
        startsAt: null,
        endsAt: null,
        revision: 1,
      },
    ];
    let resolve!: (value: unknown) => void;
    mock.publish.mockImplementation(
      () =>
        new Promise((r) => {
          resolve = r;
        }),
    );
    render(<AssessmentPublicationForm draft={draft} onPublished={onPublished} />);
    fireEvent.click(await screen.findByRole("checkbox", { name: "Aluno A" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar publicação" }));
    await waitFor(() =>
      expect(mock.publish).toHaveBeenCalledWith({
        data: expect.objectContaining({
          draftId: draft.id,
          expectedRevision: 1,
          audience: expect.objectContaining({ kind: "students", studentIds: [ids.studentA] }),
        }),
      }),
    );
    expect(mock.success).not.toHaveBeenCalled();
    expect(onPublished).not.toHaveBeenCalled();
    resolve({ ok: false, code: "CONFLICT", message: "A revisão da avaliação mudou." });
    expect(await screen.findByRole("alert")).toHaveTextContent("A revisão da avaliação mudou");
    expect(screen.getByRole("checkbox", { name: "Aluno A" })).toBeChecked();
  });
});
