import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { AppShell, Page } from "@/components/vyron/AppShell";
import { PageHead, Panel } from "@/components/vyron/ui";
import { listJourneyDaysFn } from "@/lib/essentra.functions";
import { meta } from "@/components/vyron/meta";

export const Route = createFileRoute("/_authenticated/admin/jornada")({
  head: () => meta("Admin · Jornada", "Configure o planejamento de 30 dias da ESSENTRA."),
  component: AdminJourneyPage,
});

function AdminJourneyPage() {
  const days = useQuery({
    queryKey: ["admin-journey-days"],
    queryFn: () => listJourneyDaysFn({ data: {} }),
  });
  const rows = days.data?.ok ? days.data.data : [];

  return (
    <AppShell role="admin">
      <Page>
        <PageHead
          title="Jornada e planejamento"
          sub="Revise os dias configurados para o Método RECOMEÇO."
        />
        <Panel title="Planejamento de 30 dias">
          {days.isLoading && <p className="text-sm text-muted-foreground">Carregando…</p>}
          {!days.isLoading && !rows.length && (
            <p className="text-sm text-muted-foreground">
              Nenhum dia configurado. A migration cria a estrutura; cadastre os conteúdos nesta área
              após conectar o Supabase.
            </p>
          )}
          {!!rows.length && (
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {rows.map((day) => (
                <div key={day.id} className="rounded-lg border border-border bg-background p-3">
                  <p className="text-xs font-bold uppercase text-primary">Dia {day.dayNumber}</p>
                  <p className="mt-1 text-sm font-semibold">{day.title}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {day.completed ? "Concluído por você" : "Conteúdo cadastrado"}
                  </p>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </Page>
    </AppShell>
  );
}
