import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultAiConfig } from "@/lib/ai/contracts";
import { AiConfigForm } from "@/components/vyron/ai/AiConfigForm";
import { AiActivityPanel } from "@/components/vyron/ai/AiActivityPanel";
import { AiAdminPage } from "@/components/vyron/ai/AiAdminPage";

const mock = vi.hoisted(() => ({
  save: vi.fn(),
  secret: vi.fn(),
  remove: vi.fn(),
  load: vi.fn(),
  metrics: vi.fn(),
  capabilities: vi.fn(),
  overview: vi.fn(),
  models: vi.fn(),
  price: vi.fn(),
  success: vi.fn(),
  roles: ["admin"] as string[],
}));
vi.mock("@/lib/ai.functions", () => ({
  saveAiConfigFn: mock.save,
  replaceProviderSecretFn: mock.secret,
  removeProviderSecretFn: mock.remove,
  getAiConfigFn: mock.load,
  getAiMetricsFn: mock.metrics,
  getAiAdminCapabilitiesFn: mock.capabilities,
  getAiOverviewFn: mock.overview,
  listAiModelsFn: mock.models,
  setAiModelPriceFn: mock.price,
  enqueueAiJobFn: vi.fn(),
  getAiJobFn: vi.fn(),
  retryAiJobFn: vi.fn(),
}));
vi.mock("@/components/vyron/AuthProvider", () => ({
  useAccount: () => ({ account: { id: "fixture-admin", roles: mock.roles }, loading: false }),
}));
vi.mock("@/components/vyron/AppShell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));
vi.mock("sonner", () => ({ toast: { success: mock.success, error: vi.fn() } }));
afterEach(cleanup);
beforeEach(() => {
  vi.clearAllMocks();
  mock.roles = ["admin"];
});
const config = () => structuredClone(defaultAiConfig);

describe("AI administration", () => {
  it("shows an untested connection and blocks enabling with zero limits", async () => {
    render(<AiConfigForm config={config()} vaultAvailable onSaved={vi.fn()} />);
    expect(screen.getByText("Não testada")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: "IA ativada" }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar configuração" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("limites positivos");
    expect(mock.save).not.toHaveBeenCalled();
    expect(mock.success).not.toHaveBeenCalled();
  });
  it("clears a submitted credential and never announces success for a failed save", async () => {
    mock.secret.mockResolvedValue({
      ok: false,
      code: "PROVIDER_UNAVAILABLE",
      message: "Armazenamento indisponível.",
    });
    render(<AiConfigForm config={config()} vaultAvailable onSaved={vi.fn()} />);
    const input = screen.getByLabelText("Nova credencial");
    fireEvent.change(input, { target: { value: "fixture-private-provider-key" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar credencial" }));
    await waitFor(() => expect(mock.secret).toHaveBeenCalledTimes(1));
    expect(input).toHaveValue("");
    expect(await screen.findByRole("alert")).toHaveTextContent("Armazenamento indisponível.");
    expect(mock.success).not.toHaveBeenCalled();
  });
  it("saves activation and deactivation only after server confirmation", async () => {
    const ready = config();
    ready.connection = {
      ...ready.connection,
      status: "ok",
      structuredOutput: true,
      tools: true,
      embeddings: true,
    };
    ready.generation = { provider: "openai", model: "fixture-generation", secretConfigured: true };
    ready.embeddings = {
      provider: "openai",
      model: "fixture-embedding",
      dimension: 2,
      secretConfigured: true,
    };
    ready.limits = {
      ...ready.limits,
      globalDailyRequests: 100,
      userDailyRequests: 10,
      requestsPerMinute: 10,
      maxConcurrent: 1,
      maxInputTokens: 2000,
      maxOutputTokens: 100,
    };
    const onSaved = vi.fn();
    mock.save
      .mockResolvedValueOnce({ ok: true, data: { ...ready, version: 2, enabled: true } })
      .mockResolvedValueOnce({
        ok: false,
        code: "CONFLICT",
        message: "A configuração mudou. Atualize a página.",
      });
    render(<AiConfigForm config={ready} vaultAvailable onSaved={onSaved} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "IA ativada" }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar configuração" }));
    await waitFor(() =>
      expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ enabled: true })),
    );
    expect(mock.save.mock.calls[0]?.[0].data.patch.enabled).toBe(true);
    mock.success.mockClear();
    fireEvent.click(screen.getByRole("checkbox", { name: "IA ativada" }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar configuração" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("A configuração mudou.");
    expect(mock.save.mock.calls[1]?.[0].data.patch.enabled).toBe(false);
    expect(mock.success).not.toHaveBeenCalled();
  });
  it("preserves unknown consumption in the activity panel", () => {
    render(
      <AiActivityPanel
        metrics={{
          requestCount: 1,
          successCount: 1,
          failureCount: 0,
          activeCount: 0,
          inputTokens: null,
          outputTokens: null,
          costMicros: null,
          estimatedCostMicros: null,
          unknownUsageCount: 1,
          currencies: [],
          events: [],
        }}
        onFilter={vi.fn()}
        loading={false}
      />,
    );
    expect(screen.getAllByText("Não informado").length).toBeGreaterThanOrEqual(3);
    expect(screen.getByText("Nenhuma atividade registrada neste período.")).toBeInTheDocument();
  });
  it("preserves unsaved fields when a connection test updates the same config version", () => {
    const initial = config();
    const { rerender } = render(<AiConfigForm config={initial} vaultAvailable onSaved={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("Modelo de geração"), {
      target: { value: "unsaved-model" },
    });
    rerender(
      <AiConfigForm
        config={{ ...initial, connection: { ...initial.connection, status: "error" } }}
        vaultAvailable
        onSaved={vi.fn()}
      />,
    );
    expect(screen.getByLabelText("Modelo de geração")).toHaveValue("unsaved-model");
  });
  it("denies a student before loading administrative data", () => {
    mock.roles = ["aluno"];
    render(<AiAdminPage />);
    expect(screen.getByText("Acesso restrito à administração.")).toBeInTheDocument();
    expect(mock.load).not.toHaveBeenCalled();
    expect(mock.metrics).not.toHaveBeenCalled();
  });
});
