import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Panel, Stat, Table } from "../ui";
import { aiOperationSchema } from "@/lib/ai/contracts";
import type { AiMetrics, UsageFilter } from "@/lib/ai/contracts";

const field = "mt-1 w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2 text-sm";
function localDate(value: Date) {
  return new Date(value.getTime() - value.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
export function aiAmount(value: number | null, currency?: string): string {
  if (value === null) return "Não informado";
  return currency
    ? new Intl.NumberFormat("pt-BR", {
        style: "currency",
        currency,
        maximumFractionDigits: 6,
      }).format(value / 1000000)
    : value.toLocaleString("pt-BR");
}
export function AiActivityPanel({
  metrics,
  onFilter,
  loading,
}: {
  metrics: AiMetrics | null;
  onFilter: (filter: UsageFilter) => void | Promise<void>;
  loading: boolean;
}) {
  const [from, setFrom] = useState(localDate(new Date(Date.now() - 30 * 86400000))),
    [to, setTo] = useState(localDate(new Date()));
  const [operation, setOperation] = useState(""),
    [courseId, setCourseId] = useState(""),
    [actorId, setActorId] = useState(""),
    [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-4">
      <Panel title="Atividade e consumo">
        <form
          className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3"
          onSubmit={(event) => {
            event.preventDefault();
            setError(null);
            if (
              !Number.isFinite(Date.parse(from)) ||
              !Number.isFinite(Date.parse(to)) ||
              Date.parse(from) >= Date.parse(to)
            ) {
              setError("Selecione um período válido.");
              return;
            }
            void onFilter({
              from: new Date(from).toISOString(),
              to: new Date(to).toISOString(),
              limit: 100,
              ...(operation ? { operation: aiOperationSchema.parse(operation) } : {}),
              ...(courseId.trim() ? { courseId: courseId.trim() } : {}),
              ...(actorId.trim() ? { actorId: actorId.trim() } : {}),
            });
          }}
        >
          <label className="text-sm">
            De
            <input
              className={field}
              type="datetime-local"
              value={from}
              onChange={(event) => setFrom(event.target.value)}
            />
          </label>
          <label className="text-sm">
            Até
            <input
              className={field}
              type="datetime-local"
              value={to}
              onChange={(event) => setTo(event.target.value)}
            />
          </label>
          <label className="text-sm">
            Função
            <select
              className={field}
              value={operation}
              onChange={(event) => setOperation(event.target.value)}
            >
              <option value="">Todas</option>
              {aiOperationSchema.options.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            ID do curso
            <input
              className={field}
              value={courseId}
              onChange={(event) => setCourseId(event.target.value)}
            />
          </label>
          <label className="text-sm">
            ID da conta
            <input
              className={field}
              value={actorId}
              onChange={(event) => setActorId(event.target.value)}
            />
          </label>
          <Button type="submit" className="self-end" disabled={loading}>
            {loading ? "Consultando…" : "Filtrar atividade"}
          </Button>
        </form>
        {error && (
          <p className="mt-3 text-sm" role="alert">
            {error}
          </p>
        )}
      </Panel>
      {metrics && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Stat label="Requisições no período" value={aiAmount(metrics.requestCount)} />
            <Stat label="Tokens de entrada" value={aiAmount(metrics.inputTokens)} />
            <Stat label="Tokens de saída" value={aiAmount(metrics.outputTokens)} />
            <Stat label="Falhas" value={aiAmount(metrics.failureCount)} />
          </div>
          <Panel title="Custos informados e estimados">
            {metrics.currencies.length ? (
              metrics.currencies.map((row) => (
                <div key={row.currency} className="mb-3 grid gap-2 text-sm sm:grid-cols-3">
                  <b>{row.currency}</b>
                  <span>Custo informado: {aiAmount(row.costMicros, row.currency)}</span>
                  <span>
                    Estimativa por tokens: {aiAmount(row.estimatedCostMicros, row.currency)}
                  </span>
                </div>
              ))
            ) : (
              <p className="text-sm">Não informado</p>
            )}
            <p className="text-xs text-muted-foreground">
              {metrics.unknownUsageCount} requisições com dados de uso incompletos. Estimativas são
              apresentadas separadamente do custo informado pelo provedor.
            </p>
          </Panel>
          {metrics.events.length ? (
            <Table
              head={[
                "Data",
                "Função",
                "Conta",
                "Modelo",
                "Tokens (entrada / saída)",
                "Custo informado",
                "Estado",
              ]}
              rows={metrics.events.map((event) => [
                new Date(event.createdAt).toLocaleString("pt-BR"),
                event.operation,
                <span className="break-all" key="actor">
                  {event.actorId}
                </span>,
                <span className="break-all" key="model">
                  {event.provider} / {event.model}
                </span>,
                `${aiAmount(event.inputTokens)} / ${aiAmount(event.outputTokens)}`,
                aiAmount(event.costMicros, event.currency),
                event.status === "succeeded"
                  ? "Concluída"
                  : `Falhou: ${event.errorCode ?? "Erro indisponível"}`,
              ])}
            />
          ) : (
            <Panel>
              <p className="text-sm text-muted-foreground">
                Nenhuma atividade registrada neste período.
              </p>
            </Panel>
          )}
          <p className="text-xs text-muted-foreground">
            Os totais consideram todo o período filtrado. A lista mostra até 100 registros mais
            recentes.
          </p>
        </>
      )}
    </div>
  );
}
