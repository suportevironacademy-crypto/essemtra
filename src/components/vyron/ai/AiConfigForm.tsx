import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Panel } from "../ui";
import { aiConfigPatchSchema, aiToolNames } from "@/lib/ai/contracts";
import type { AiConfigPatch, ProviderId, PublicAiConfig } from "@/lib/ai/contracts";
import {
  getAiConfigFn,
  listAiModelsFn,
  removeProviderSecretFn,
  replaceProviderSecretFn,
  saveAiConfigFn,
  setAiModelPriceFn,
} from "@/lib/ai.functions";

const inputClass =
  "mt-1 w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground";
const providerNames = { lovable: "Lovable", vercel: "Vercel AI Gateway", openai: "OpenAI" };
const toolLabels = {
  search_lessons: "Buscar aulas autorizadas",
  search_materials: "Buscar materiais autorizados",
  generate_exercise: "Gerar rascunhos de exercícios",
  generate_exam: "Gerar rascunhos de provas",
  analyze_attempt: "Propor análise de uma entrega",
  analyze_answers: "Analisar respostas",
  recommend_content: "Recomendar conteúdo do curso",
  read_student_context: "Consultar contexto do aluno",
  read_progress: "Consultar progresso",
  read_grades: "Consultar notas liberadas",
  read_plan: "Consultar plano do aluno",
  support_chat: "Atender dúvidas na plataforma",
  create_ticket: "Criar chamado confirmado pelo aluno",
  create_review: "Criar rascunho de revisão",
};
export type ConfigSection = "global" | "behavior" | "permissions" | "automations";
function ProviderOptions() {
  return Object.entries(providerNames).map(([key, name]) => (
    <option key={key} value={key}>
      {name}
    </option>
  ));
}

export function AiConfigForm({
  config,
  vaultAvailable,
  onSaved,
  section = "global",
}: {
  config: PublicAiConfig;
  vaultAvailable: boolean;
  onSaved: (config: PublicAiConfig) => void;
  section?: ConfigSection;
}) {
  const [draft, setDraft] = useState(config),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null);
  const [secret, setSecret] = useState(""),
    [secretProvider, setSecretProvider] = useState<ProviderId>(config.generation.provider);
  const [models, setModels] = useState<
    Partial<Record<ProviderId, { id: string; name?: string }[]>>
  >({});
  const [notice, setNotice] = useState<string | null>(null),
    [priceInput, setPriceInput] = useState(""),
    [priceOutput, setPriceOutput] = useState("");
  const [priceKind, setPriceKind] = useState<"generation" | "embeddings">("generation");
  useEffect(() => {
    setDraft((old) => (old.version === config.version ? old : config));
  }, [config]);
  useEffect(() => {
    setSecret("");
    setModels({});
  }, [config.version]);
  const update = (patch: Partial<PublicAiConfig>) => setDraft((old) => ({ ...old, ...patch }));
  const patch = (): AiConfigPatch => ({
    enabled: draft.enabled,
    generation: { provider: draft.generation.provider, model: draft.generation.model },
    embeddings: {
      provider: draft.embeddings.provider,
      model: draft.embeddings.model,
      dimension: draft.embeddings.dimension,
    },
    limits: draft.limits,
    behavior: draft.behavior,
    permissions: draft.permissions,
    automations: draft.automations,
    autonomy: draft.autonomy,
    temperature: draft.temperature,
  });
  const save = async () => {
    setError(null);
    const parsed = aiConfigPatchSchema.safeParse(patch());
    if (!parsed.success) {
      setError("Revise os valores e os limites da configuração.");
      return;
    }
    if (
      draft.enabled &&
      (
        [
          "globalDailyRequests",
          "userDailyRequests",
          "requestsPerMinute",
          "maxConcurrent",
          "maxInputTokens",
          "maxOutputTokens",
        ] as const
      ).some((key) => draft.limits[key] <= 0)
    ) {
      setError("Informe limites positivos antes de ativar a IA.");
      return;
    }
    if (
      draft.enabled &&
      (!draft.generation.model ||
        !draft.embeddings.model ||
        !draft.embeddings.dimension ||
        !draft.generation.secretConfigured ||
        !draft.embeddings.secretConfigured ||
        config.connection.status !== "ok" ||
        config.connection.configVersion !== config.version)
    ) {
      setError("Configure os modelos, credenciais e teste a conexão antes de ativar.");
      return;
    }
    setBusy(true);
    try {
      const result = await saveAiConfigFn({
        data: { expectedVersion: config.version, patch: parsed.data },
      });
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setDraft(result.data);
      onSaved(result.data);
      toast.success(
        result.data.enabled
          ? "Configuração salva. IA ativada."
          : "Configuração salva. IA desativada.",
      );
    } catch {
      setError("Não foi possível salvar a configuração. Tente novamente.");
    } finally {
      setBusy(false);
    }
  };
  const credential = async (remove = false) => {
    const submitted = secret;
    setSecret("");
    setError(null);
    setBusy(true);
    try {
      if (!remove && (submitted.trim().length < 12 || /[\r\n]/.test(submitted))) {
        setError("Informe uma credencial válida.");
        return;
      }
      const result = remove
        ? await removeProviderSecretFn({ data: { provider: secretProvider } })
        : await replaceProviderSecretFn({ data: { provider: secretProvider, secret: submitted } });
      if (!result.ok) {
        setError(result.message);
        return;
      }
      const refreshed = await getAiConfigFn();
      if (!refreshed.ok) {
        setError(refreshed.message);
        return;
      }
      onSaved(refreshed.data);
      toast.success(remove ? "Credencial removida." : "Credencial salva. Teste a conexão.");
    } catch {
      setError("Não foi possível atualizar a credencial.");
    } finally {
      setBusy(false);
    }
  };
  const loadModels = async (provider: ProviderId) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await listAiModelsFn({ data: { provider, configVersion: config.version } });
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setModels((old) => ({ ...old, [provider]: result.data.models }));
      setNotice(
        result.data.catalogAvailable
          ? `${result.data.models.length} modelos consultados no provedor. Valide os modelos escolhidos com o teste de conexão.`
          : "O provedor não disponibiliza catálogo. Informe o identificador e teste a conexão.",
      );
    } catch {
      setError("Não foi possível consultar o catálogo de modelos.");
    } finally {
      setBusy(false);
    }
  };
  const savePrice = async () => {
    setBusy(true);
    setError(null);
    try {
      const micros = (value: string) => {
        if (!/^\d{1,10}(\.\d{1,6})?$/.test(value)) throw new Error();
        const [whole, fraction = ""] = value.split(".");
        const amount = Number(BigInt(whole!) * 1000000n + BigInt(fraction.padEnd(6, "0")));
        if (!Number.isSafeInteger(amount)) throw new Error();
        return amount;
      };
      const result = await setAiModelPriceFn({
        data: {
          provider: draft[priceKind].provider,
          model: draft[priceKind].model,
          currency: draft.limits.currency,
          inputMicrosPerMillion: micros(priceInput),
          outputMicrosPerMillion: micros(priceOutput),
          source: "manual",
        },
      });
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setPriceInput("");
      setPriceOutput("");
      toast.success("Nova versão de preço registrada.");
    } catch {
      setError("Informe preços válidos com até seis casas decimais.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      noValidate
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      {error && (
        <p
          role="alert"
          className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm"
        >
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="text-sm text-muted-foreground">
          {notice}
        </p>
      )}
      {section === "global" && (
        <>
          <Panel title="Configuração global">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-center gap-2 font-medium">
                <input
                  type="checkbox"
                  checked={draft.enabled}
                  onChange={(event) => update({ enabled: event.target.checked })}
                />
                IA ativada
              </label>
              <span className="text-sm">
                Conexão:{" "}
                <b>
                  {config.connection.status === "untested"
                    ? "Não testada"
                    : config.connection.status === "ok"
                      ? "Validada"
                      : "Falhou"}
                </b>
              </span>
            </div>
            <div className="grid min-w-0 gap-4 md:grid-cols-2">
              {(["generation", "embeddings"] as const).map((kind) => (
                <fieldset
                  key={kind}
                  className="min-w-0 space-y-3 rounded-lg border border-border p-3"
                >
                  <legend className="px-1 text-sm font-semibold">
                    {kind === "generation" ? "Geração de conteúdo" : "Busca semântica (embeddings)"}
                  </legend>
                  <label className="block text-sm">
                    Provedor de {kind === "generation" ? "geração" : "embeddings"}
                    <select
                      className={inputClass}
                      value={draft[kind].provider}
                      onChange={(event) =>
                        update({
                          [kind]: { ...draft[kind], provider: event.target.value as ProviderId },
                        })
                      }
                    >
                      <ProviderOptions />
                    </select>
                  </label>
                  <label className="block text-sm">
                    Modelo de {kind === "generation" ? "geração" : "embeddings"}
                    <input
                      className={inputClass}
                      list={`ai-models-${kind}`}
                      value={draft[kind].model}
                      onChange={(event) =>
                        update({ [kind]: { ...draft[kind], model: event.target.value } })
                      }
                    />
                    <datalist id={`ai-models-${kind}`}>
                      {(models[draft[kind].provider] ?? []).map((model) => (
                        <option key={model.id} value={model.id}>
                          {model.name ?? model.id}
                        </option>
                      ))}
                    </datalist>
                  </label>
                  {kind === "embeddings" && (
                    <label className="block text-sm">
                      Dimensão dos embeddings
                      <input
                        className={inputClass}
                        type="number"
                        min={1}
                        max={65536}
                        value={draft.embeddings.dimension}
                        onChange={(event) =>
                          update({
                            embeddings: {
                              ...draft.embeddings,
                              dimension: Number(event.target.value),
                            },
                          })
                        }
                      />
                    </label>
                  )}
                  <p className="text-xs text-muted-foreground">
                    Credencial: {config[kind].secretConfigured ? "Configurada" : "Não configurada"}
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy}
                    onClick={() => void loadModels(draft[kind].provider)}
                  >
                    Consultar modelos de {kind === "generation" ? "geração" : "embeddings"}
                  </Button>
                </fieldset>
              ))}
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <label className="text-sm">
                Temperatura
                <input
                  className={inputClass}
                  type="number"
                  min={0}
                  max={2}
                  step={0.1}
                  value={draft.temperature ?? ""}
                  onChange={(event) =>
                    update({
                      temperature: event.target.value === "" ? null : Number(event.target.value),
                    })
                  }
                />
                <span className="text-xs text-muted-foreground">
                  {config.connection.temperature
                    ? "Compatibilidade validada."
                    : "Opcional. Será usada após validar a compatibilidade no teste de conexão."}
                </span>
              </label>
              <label className="text-sm">
                Modo de autonomia
                <select
                  className={inputClass}
                  value={draft.autonomy}
                  onChange={(event) =>
                    update({ autonomy: event.target.value as "manual" | "drafts" })
                  }
                >
                  <option value="manual">Ações solicitadas pelo usuário</option>
                  <option value="drafts">Rascunhos com revisão humana</option>
                </select>
              </label>
            </div>
          </Panel>
          <Panel title="Credencial protegida">
            <p className="mb-3 text-sm text-muted-foreground">
              A chave não será exibida novamente. Substituir ou remover exige um novo teste de
              conexão.
            </p>
            {!vaultAvailable && (
              <p className="mb-3 text-sm">
                Cadastro indisponível: o armazenamento seguro precisa estar disponível.
              </p>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm">
                Provedor da credencial
                <select
                  className={inputClass}
                  value={secretProvider}
                  onChange={(event) => {
                    setSecretProvider(event.target.value as ProviderId);
                    setSecret("");
                  }}
                >
                  <ProviderOptions />
                </select>
              </label>
              <label className="text-sm">
                Nova credencial
                <input
                  className={inputClass}
                  type="password"
                  autoComplete="new-password"
                  value={secret}
                  maxLength={4096}
                  onChange={(event) => setSecret(event.target.value)}
                  disabled={!vaultAvailable || busy}
                />
              </label>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                type="button"
                disabled={busy || !vaultAvailable}
                onClick={() => void credential()}
              >
                Salvar credencial
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => void credential(true)}
              >
                Remover credencial
              </Button>
            </div>
          </Panel>
          <Panel title="Limites de uso">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {(
                [
                  { key: "globalDailyRequests", label: "Requisições por dia (plataforma)" },
                  { key: "userDailyRequests", label: "Requisições por dia (conta)" },
                  { key: "requestsPerMinute", label: "Requisições por minuto" },
                  { key: "maxConcurrent", label: "Chamadas simultâneas" },
                  { key: "maxInputTokens", label: "Limite de tokens de entrada" },
                  { key: "maxOutputTokens", label: "Limite de tokens de resposta" },
                  { key: "maxToolSteps", label: "Passos de ferramentas (1 a 5)" },
                ] as const
              ).map(({ key, label }) => (
                <label key={key} className="text-sm">
                  {label}
                  <input
                    className={inputClass}
                    type="number"
                    min={key === "maxToolSteps" ? 1 : 0}
                    max={key === "maxToolSteps" ? 5 : 1000000}
                    value={draft.limits[key]}
                    onChange={(event) =>
                      update({ limits: { ...draft.limits, [key]: Number(event.target.value) } })
                    }
                  />
                </label>
              ))}
              <label className="text-sm">
                Moeda dos limites e preços
                <input
                  className={inputClass}
                  value={draft.limits.currency}
                  maxLength={3}
                  onChange={(event) =>
                    update({
                      limits: { ...draft.limits, currency: event.target.value.toUpperCase() },
                    })
                  }
                />
              </label>
              <label className="text-sm">
                Teto diário em micros da moeda
                <input
                  className={inputClass}
                  type="number"
                  min={0}
                  value={draft.limits.dailyBudgetMicros ?? ""}
                  onChange={(event) =>
                    update({
                      limits: {
                        ...draft.limits,
                        dailyBudgetMicros:
                          event.target.value === "" ? null : Number(event.target.value),
                      },
                    })
                  }
                />
                <span className="text-xs text-muted-foreground">
                  1.000.000 micros = 1 unidade. Vazio: sem teto monetário. As outras cotas continuam
                  ativas.
                </span>
              </label>
            </div>
          </Panel>
          <Panel title="Preços dos modelos">
            <p className="mb-3 text-sm text-muted-foreground">
              Registre o preço vigente por milhão de tokens em {draft.limits.currency}. O histórico
              é preservado. Sem preço, uma chamada com teto monetário será bloqueada.
            </p>
            <label className="mb-3 block text-sm">
              Modelo para registrar preço
              <select
                className={inputClass}
                value={priceKind}
                onChange={(event) => {
                  setPriceKind(event.target.value as "generation" | "embeddings");
                  setPriceInput("");
                  setPriceOutput("");
                }}
              >
                <option value="generation">
                  Geração: {draft.generation.model || "Selecione um modelo"}
                </option>
                <option value="embeddings">
                  Embeddings: {draft.embeddings.model || "Selecione um modelo"}
                </option>
              </select>
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm">
                Preço de entrada por milhão
                <input
                  className={inputClass}
                  inputMode="decimal"
                  value={priceInput}
                  onChange={(event) => setPriceInput(event.target.value)}
                />
              </label>
              <label className="text-sm">
                Preço de saída por milhão
                <input
                  className={inputClass}
                  inputMode="decimal"
                  value={priceOutput}
                  onChange={(event) => setPriceOutput(event.target.value)}
                />
              </label>
            </div>
            <Button
              type="button"
              className="mt-3"
              variant="outline"
              disabled={busy || !draft[priceKind].model}
              onClick={() => void savePrice()}
            >
              Registrar preço
            </Button>
          </Panel>
        </>
      )}
      {section === "behavior" && (
        <Panel title="Comportamento da IA">
          <div className="grid gap-4 sm:grid-cols-2">
            {(["tone", "formality", "depth", "language"] as const).map((key, index) => (
              <label key={key} className="text-sm">
                {["Tom de voz", "Formalidade", "Profundidade", "Idioma das respostas"][index]}
                <input
                  className={inputClass}
                  value={draft.behavior[key]}
                  onChange={(event) =>
                    update({ behavior: { ...draft.behavior, [key]: event.target.value } })
                  }
                />
              </label>
            ))}
            {(["instructions", "additionalRules"] as const).map((key, index) => (
              <label key={key} className="text-sm sm:col-span-2">
                {index === 0 ? "Instruções globais" : "Regras complementares"}
                <textarea
                  className={inputClass}
                  rows={5}
                  value={draft.behavior[key]}
                  onChange={(event) =>
                    update({ behavior: { ...draft.behavior, [key]: event.target.value } })
                  }
                />
              </label>
            ))}
            {(["allowedTopics", "prohibitedTopics"] as const).map((key, index) => (
              <label key={key} className="text-sm">
                {index === 0
                  ? "Assuntos permitidos (um por linha)"
                  : "Assuntos proibidos (um por linha)"}
                <textarea
                  className={inputClass}
                  rows={4}
                  value={draft.behavior[key].join("\n")}
                  onChange={(event) =>
                    update({
                      behavior: { ...draft.behavior, [key]: event.target.value.split("\n") },
                    })
                  }
                />
              </label>
            ))}
          </div>
          <p className="mt-3 text-sm text-muted-foreground">
            As instruções respeitam as permissões da conta e a revisão humana de avaliações e notas.
          </p>
        </Panel>
      )}
      {section === "permissions" && (
        <Panel title="Permissões das ferramentas">
          <div className="grid gap-3 sm:grid-cols-2">
            {aiToolNames.map((tool) => (
              <label
                key={tool}
                className="flex items-start gap-2 rounded-lg border border-border p-3 text-sm"
              >
                <input
                  className="mt-1"
                  type="checkbox"
                  checked={draft.permissions[tool]}
                  onChange={(event) =>
                    update({ permissions: { ...draft.permissions, [tool]: event.target.checked } })
                  }
                />
                <span>
                  {toolLabels[tool]}
                  <small className="mt-1 block text-muted-foreground">
                    Somente no conteúdo e nos dados autorizados para a conta.
                  </small>
                </span>
              </label>
            ))}
          </div>
        </Panel>
      )}
      {section === "automations" && (
        <Panel title="Automações">
          <p className="mb-4 text-sm text-muted-foreground">
            Ative cada fluxo separadamente. Toda geração cria um rascunho ou uma proposta para
            revisão humana. Desativar uma automação preserva a geração manual autorizada.
          </p>
          {(
            [
              { key: "onLessonPublished", label: "Gerar rascunho ao publicar uma aula" },
              { key: "onLiveEnded", label: "Gerar rascunho ao encerrar aula ao vivo" },
              { key: "onAttemptSubmitted", label: "Analisar uma avaliação entregue" },
            ] as const
          ).map(({ key, label }) => (
            <label key={key} className="mb-3 flex items-center gap-2 text-sm text-muted-foreground">
              <input
                type="checkbox"
                checked={draft.automations[key]}
                disabled={busy}
                onChange={(event) =>
                  update({ automations: { ...draft.automations, [key]: event.target.checked } })
                }
              />
              {label}
            </label>
          ))}
        </Panel>
      )}
      <Button type="submit" disabled={busy}>
        {busy ? "Salvando…" : "Salvar configuração"}
      </Button>
    </form>
  );
}
