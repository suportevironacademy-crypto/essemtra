import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AiKnowledgePanel } from "@/components/vyron/ai/AiKnowledgePanel";
const mock = vi.hoisted(() => ({
  upload: vi.fn(),
  signed: vi.fn(),
  extract: vi.fn(),
  index: vi.fn(),
  status: vi.fn(),
  articles: vi.fn(),
  save: vi.fn(),
  refresh: vi.fn(),
  remove: vi.fn(),
  download: vi.fn(),
}));
vi.mock("@/lib/ai.functions", () => ({
  createMaterialUploadFn: mock.upload,
  requestMaterialExtractionFn: mock.extract,
  requestContentIndexFn: mock.index,
  getContentIndexStatusFn: mock.status,
  removeMaterialFn: mock.remove,
  getMaterialDownloadFn: mock.download,
}));
vi.mock("@/lib/support.functions", () => ({
  listHelpArticlesFn: mock.articles,
  saveHelpArticleFn: mock.save,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { storage: { from: () => ({ uploadToSignedUrl: mock.signed }) } },
}));
vi.mock("@/components/vyron/AuthProvider", () => ({
  useAccount: () => ({ account: { id: "admin", roles: ["admin"] }, loading: false }),
}));
vi.mock("@/components/vyron/AppShell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));
vi.mock("@/components/vyron/ai/AiJobStatus", () => ({ AiJobStatus: () => null }));
const courseId = "20000000-0000-4000-8000-000000000001",
  lessonId = "40000000-0000-4000-8000-000000000001";
vi.mock("@/hooks/useAcademyCatalog", () => ({
  useAcademyCatalog: () => ({
    loading: false,
    error: null,
    refresh: mock.refresh,
    data: {
      courses: [{ id: courseId, title: "Curso real" }],
      lessons: [{ id: lessonId, title: "Aula real", version: 1 }],
      materials: [
        {
          id: "50000000-0000-4000-8000-000000000001",
          lessonId,
          lessonVersion: 1,
          extractionStatus: "needs_content",
          mimeType: "application/pdf",
          sizeBytes: 200,
        },
      ],
      nextCursor: null,
    },
  }),
}));
beforeEach(() => {
  vi.clearAllMocks();
  mock.articles.mockResolvedValue({ ok: true, data: { articles: [], nextCursor: null } });
  mock.status.mockResolvedValue({ ok: true, data: { configVersion: 42, indexes: [] } });
  mock.upload.mockResolvedValue({
    ok: true,
    data: {
      path: "private/path",
      token: "signed-token",
      material: { id: "50000000-0000-4000-8000-000000000002" },
    },
  });
  mock.signed.mockResolvedValue({ error: null });
  mock.extract.mockResolvedValue({ ok: true, data: { id: "extraction-job" } });
  mock.index.mockResolvedValue({ ok: true, data: { id: "index-job" } });
});
afterEach(cleanup);
describe("official knowledge controls", () => {
  it("validates the file size before requesting upload and shows textless PDF as needing content", async () => {
    render(<AiKnowledgePanel role="admin" />);
    fireEvent.change(screen.getByLabelText("Curso do conhecimento"), {
      target: { value: courseId },
    });
    fireEvent.change(screen.getByLabelText("Aula do material"), { target: { value: lessonId } });
    expect(screen.getByText(/Complementação de texto necessária/)).toBeInTheDocument();
    const file = new File(["x"], "large.pdf", { type: "application/pdf" });
    Object.defineProperty(file, "size", { value: 20 * 1024 * 1024 + 1 });
    fireEvent.change(screen.getByLabelText("Arquivo oficial"), { target: { files: [file] } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar e extrair material" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("20 MiB");
    expect(mock.upload).not.toHaveBeenCalled();
  });
  it("uploads through the signed private path before requesting extraction and indexes with current config version", async () => {
    render(<AiKnowledgePanel role="professor" />);
    fireEvent.change(screen.getByLabelText("Curso do conhecimento"), {
      target: { value: courseId },
    });
    fireEvent.change(screen.getByLabelText("Aula do material"), { target: { value: lessonId } });
    const file = new File(["conteúdo oficial"], "material.txt", { type: "text/plain" });
    fireEvent.change(screen.getByLabelText("Arquivo oficial"), { target: { files: [file] } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar e extrair material" }));
    await waitFor(() =>
      expect(mock.extract).toHaveBeenCalledWith({
        data: { materialId: "50000000-0000-4000-8000-000000000002" },
      }),
    );
    expect(mock.signed).toHaveBeenCalledWith("private/path", "signed-token", file, {
      contentType: "text/plain",
    });
    fireEvent.click(screen.getByRole("button", { name: "Construir índice do curso" }));
    await waitFor(() =>
      expect(mock.index).toHaveBeenCalledWith({ data: { courseId, embeddingConfigVersion: 42 } }),
    );
  });
  it("preserves the official article text on a CAS failure", async () => {
    mock.save.mockResolvedValue({
      ok: false,
      code: "CONFLICT",
      message: "Artigo alterado em outra sessão.",
    });
    render(<AiKnowledgePanel role="admin" />);
    fireEvent.click(screen.getByRole("button", { name: "Novo artigo oficial" }));
    fireEvent.change(screen.getByLabelText("Título do artigo"), {
      target: { value: "Ajuda oficial" },
    });
    fireEvent.change(screen.getByLabelText("Endereço do artigo"), {
      target: { value: "ajuda-oficial" },
    });
    fireEvent.change(screen.getByLabelText("Texto oficial do artigo"), {
      target: { value: "Texto importante que deve permanecer." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Salvar artigo" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Artigo alterado");
    expect(screen.getByLabelText("Texto oficial do artigo")).toHaveValue(
      "Texto importante que deve permanecer.",
    );
  });
});
