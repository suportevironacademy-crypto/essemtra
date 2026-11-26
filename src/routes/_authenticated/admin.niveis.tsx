import { createFileRoute } from "@tanstack/react-router";
import { AppShell, Page } from "@/components/vyron/AppShell";
import { PageHead, Panel } from "@/components/vyron/ui";
import { LevelRules } from "@/components/vyron/sections";
import { meta } from "@/components/vyron/meta";

export const Route = createFileRoute("/_authenticated/admin/niveis")({
  head: () => meta("Níveis — Admin", "Configure as faixas de desempenho de cada nível."),
  component: Niveis,
});

const flow = [
  "Aula",
  "Avaliação",
  "Correção",
  "Análise",
  "Dificuldades",
  "Reforço",
  "Nova avaliação",
  "Evolução",
  "Avanço de nível",
];

function Niveis() {
  return (
    <AppShell role="admin">
      <Page>
        <PageHead
          title="Níveis"
          sub="O nível do aluno é definido pelo desempenho, não apenas por aulas assistidas."
        />
        <div className="grid gap-4 lg:grid-cols-2">
          <LevelRules />
          <Panel title="Ciclo de avaliação do aluno">
            <p className="mb-3 text-xs text-muted-foreground">
              Considera notas, erros, acertos, frequência, exercícios, conteúdos, competências e
              histórico.
            </p>
            <ol className="flex flex-wrap gap-2 text-xs">
              {flow.map((f, i) => (
                <li key={f} className="rounded-full border border-border px-3 py-1">
                  <span className="text-primary">{i + 1}.</span> {f}
                </li>
              ))}
            </ol>
          </Panel>
        </div>
      </Page>
    </AppShell>
  );
}
