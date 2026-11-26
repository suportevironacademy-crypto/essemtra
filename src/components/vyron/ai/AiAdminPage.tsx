import { useCallback, useEffect, useRef, useState } from "react";
import { AppShell } from "../AppShell";
import { useAccount } from "../AuthProvider";
import { PageHead, Panel, Stat, Tabs, Tag } from "../ui";
import { Button } from "@/components/ui/button";
import {
  enqueueAiJobFn,
  getAiAdminCapabilitiesFn,
  getAiConfigFn,
  getAiMetricsFn,
  getAiOverviewFn,
} from "@/lib/ai.functions";
import type { AiMetrics, PublicAiConfig, UsageFilter } from "@/lib/ai/contracts";
import { AiConfigForm } from "./AiConfigForm";
import type { ConfigSection } from "./AiConfigForm";
import { AiActivityPanel, aiAmount } from "./AiActivityPanel";
import { AiJobStatus } from "./AiJobStatus";
import { AiKnowledgePanel } from "./AiKnowledgePanel";
import { Link } from "@tanstack/react-router";

const sections = [
  "Visão geral",
  "Configuração global",
  "Comportamento",
  "Permissões",
  "Automações",
  "Atividade e consumo",
  "Conhecimento oficial",
];
const formSections: Record<string, ConfigSection> = {
  "Configuração global": "global",
  Comportamento: "behavior",
  Permissões: "permissions",
  Automações: "automations",
};
type Overview = { exams: number; exercises: number; analyses: number; support: number };
export function AiAdminPage() {
  const { account, loading: accountLoading } = useAccount();
  const allowed = !!account?.roles.includes("admin"),
    accountId = account?.id;
  const [section, setSection] = useState(sections[0]!),
    [config, setConfig] = useState<PublicAiConfig | null>(null),
    [metrics, setMetrics] = useState<AiMetrics | null>(null);
  const [overview, setOverview] = useState<Overview | null>(null),
    [vaultAvailable, setVaultAvailable] = useState(false),
    [loading, setLoading] = useState(false),
    [error, setError] = useState<string | null>(null);
  const [activityMetrics, setActivityMetrics] = useState<AiMetrics | null>(null);
  const [jobId, setJobId] = useState<string | null>(null),
    [starting, setStarting] = useState(false);
  const requestGeneration = useRef(0),
    connectionKey = useRef<string | null>(null);
  useEffect(() => {
    connectionKey.current = null;
  }, [config?.version]);
  const load = useCallback(async () => {
    if (!allowed) return;
    const current = requestGeneration.current;
    setLoading(true);
    setError(null);
    const filter = {
      from: new Date(Date.now() - 30 * 86400000).toISOString(),
      to: new Date().toISOString(),
      limit: 100,
    };
    const results = await Promise.allSettled([
      getAiConfigFn(),
      getAiAdminCapabilitiesFn(),
      getAiMetricsFn({ data: filter }),
      getAiOverviewFn({ data: { from: filter.from, to: filter.to } }),
    ]);
    if (current !== requestGeneration.current) return;
    const [configuration, capabilities, activity, totals] = results;
    if (configuration.status === "fulfilled" && configuration.value.ok)
      setConfig(configuration.value.data);
    if (capabilities.status === "fulfilled" && capabilities.value.ok)
      setVaultAvailable(capabilities.value.data.vaultAvailable);
    if (activity.status === "fulfilled" && activity.value.ok) {
      setMetrics(activity.value.data);
      setActivityMetrics(activity.value.data);
    }
    if (totals.status === "fulfilled" && totals.value.ok) setOverview(totals.value.data);
    const failure = results.find((result) => result.status === "rejected" || !result.value.ok);
    if (failure)
      setError(
        failure.status === "fulfilled" && !failure.value.ok
          ? failure.value.message
          : "Não foi possível carregar a central. Tente novamente.",
      );
    setLoading(false);
  }, [allowed, accountId]);
  useEffect(() => {
    requestGeneration.current++;
    setConfig(null);
    setMetrics(null);
    setActivityMetrics(null);
    setOverview(null);
    if (!allowed || !accountId) {
      setJobId(null);
      return;
    }
    const previous = sessionStorage.getItem(`vyron-ai-admin-job:${accountId}`);
    setJobId(previous && /^[\da-f-]{36}$/i.test(previous) ? previous : null);
    void load();
    return () => {
      requestGeneration.current++;
    };
  }, [allowed, accountId, load]);
  const filter = async (input: UsageFilter) => {
    const current = requestGeneration.current;
    setLoading(true);
    setError(null);
    try {
      const result = await getAiMetricsFn({ data: input });
      if (current !== requestGeneration.current) return;
      if (result.ok) setActivityMetrics(result.data);
      else setError(result.message);
    } catch {
      if (current === requestGeneration.current)
        setError("Não foi possível consultar a atividade.");
    } finally {
      if (current === requestGeneration.current) setLoading(false);
    }
  };
  const testConnection = async () => {
    if (!config || !accountId) return;
    setStarting(true);
    setError(null);
    try {
      connectionKey.current ??= crypto.randomUUID();
      const result = await enqueueAiJobFn({
        data: {
          operation: "test_connection",
          scope: { lessonIds: [] },
          payload: {},
          idempotencyKey: connectionKey.current,
        },
      });
      if (!result.ok) {
        setError(result.message);
        return;
      }
      sessionStorage.setItem(`vyron-ai-admin-job:${accountId}`, result.data.id);
      setJobId(result.data.id);
      connectionKey.current = null;
    } catch {
      setError("Não foi possível solicitar o teste de conexão.");
    } finally {
      setStarting(false);
    }
  };
  if (accountLoading)
    return (
      <p role="status" className="p-6">
        Carregando conta…
      </p>
    );
  if (!allowed)
    return (
      <p role="alert" className="p-6">
        Acesso restrito à administração.
      </p>
    );
  return (
    <AppShell role="admin">
      <div className="ai-admin mx-auto w-full max-w-7xl space-y-5 p-4 sm:p-6">
        <Button asChild variant="outline">
          <Link to="/atividade">Abrir tarefas e notificações</Link>
        </Button>
        <PageHead
          title="Configuração da IA"
          sub="Controle os modelos, as permissões e o consumo da plataforma."
        >
          <Button variant="outline" disabled={loading} onClick={() => void load()}>
            Atualizar central
          </Button>
          <Button disabled={!config || starting || loading} onClick={() => void testConnection()}>
            {starting ? "Solicitando…" : "Testar conexão"}
          </Button>
        </PageHead>
        {error && (
          <p
            role="alert"
            className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm"
          >
            {error}
          </p>
        )}
        {loading && (
          <p role="status" className="text-sm text-muted-foreground">
            Carregando dados…
          </p>
        )}
        <AiJobStatus jobId={jobId} onFinished={load} />
        <Tabs items={sections} value={section} onChange={setSection} />
        {section === "Visão geral" && config && (
          <>
            <Panel title="Estado da IA">
              <div className="flex flex-wrap items-center gap-3">
                <Tag tone={config.enabled ? "ok" : "muted"}>
                  {config.enabled ? "Ativada" : "Desativada"}
                </Tag>
                <span className="break-all text-sm">
                  {config.generation.provider} /{" "}
                  {config.generation.model || "Modelo não configurado"}
                </span>
              </div>
              <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-muted-foreground">Conexão</dt>
                  <dd>
                    {config.connection.status === "ok"
                      ? "Validada"
                      : config.connection.status === "untested"
                        ? "Não testada"
                        : `Falhou: ${config.connection.errorCode ?? "Motivo não informado"}`}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Último teste</dt>
                  <dd>
                    {config.connection.testedAt
                      ? new Date(config.connection.testedAt).toLocaleString("pt-BR")
                      : "Ainda não realizado"}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Última atividade nos últimos 30 dias</dt>
                  <dd>
                    {metrics?.events[0]
                      ? new Date(metrics.events[0].createdAt).toLocaleString("pt-BR")
                      : "Nenhuma atividade registrada"}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Versão da configuração</dt>
                  <dd>{config.version}</dd>
                </div>
              </dl>
              <p className="mt-3 text-xs text-muted-foreground">
                O teste utiliza as cotas e registra o consumo mesmo quando a IA está desativada.
              </p>
            </Panel>
            <p className="text-sm text-muted-foreground">
              Atividade dos últimos 30 dias. Gerações e análises contam tarefas concluídas.
            </p>
            {metrics && (
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <Stat label="Requisições" value={aiAmount(metrics.requestCount)} />
                <Stat label="Chamadas ativas" value={aiAmount(metrics.activeCount)} />
                <Stat label="Falhas" value={aiAmount(metrics.failureCount)} />
                <Stat label="Tokens de entrada" value={aiAmount(metrics.inputTokens)} />
              </div>
            )}
            {overview && (
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <Stat label="Provas geradas" value={aiAmount(overview.exams)} />
                <Stat label="Exercícios gerados" value={aiAmount(overview.exercises)} />
                <Stat label="Análises concluídas" value={aiAmount(overview.analyses)} />
                <Stat label="Atendimentos concluídos" value={aiAmount(overview.support)} />
              </div>
            )}
            {metrics && (
              <Panel title="Falhas recentes">
                {metrics.events.some((event) => event.status === "failed") ? (
                  <ul className="space-y-2 text-sm">
                    {metrics.events
                      .filter((event) => event.status === "failed")
                      .slice(0, 5)
                      .map((event) => (
                        <li key={event.id} className="break-words">
                          {new Date(event.createdAt).toLocaleString("pt-BR")} · {event.operation} ·{" "}
                          {event.errorCode ?? "Motivo não informado"}
                        </li>
                      ))}
                  </ul>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    Nenhuma falha no histórico recente.
                  </p>
                )}
              </Panel>
            )}
          </>
        )}
        {config && (
          <div hidden={!formSections[section]}>
            <AiConfigForm
              config={config}
              vaultAvailable={vaultAvailable}
              onSaved={setConfig}
              section={formSections[section] ?? "global"}
            />
          </div>
        )}
        {section === "Atividade e consumo" && (
          <AiActivityPanel metrics={activityMetrics} onFilter={filter} loading={loading} />
        )}
        {section === "Conhecimento oficial" && <AiKnowledgePanel role="admin" embedded />}
        {!config && !loading && (
          <Button variant="outline" onClick={() => void load()}>
            Tentar carregar novamente
          </Button>
        )}
      </div>
    </AppShell>
  );
}
