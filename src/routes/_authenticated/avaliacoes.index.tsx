import { createFileRoute } from "@tanstack/react-router";
import { AppShell, Page } from "@/components/vyron/AppShell";
import { StudentAssessments } from "@/components/vyron/StudentAssessments";
import { meta } from "@/components/vyron/meta";
export const Route = createFileRoute("/_authenticated/avaliacoes/")({
  head: () =>
    meta(
      "Avaliações e Exercícios",
      "Suas avaliações e exercícios, prazos, respostas e resultados em um só lugar.",
    ),
  component: AssessmentPage,
});
function AssessmentPage() {
  return (
    <AppShell role="aluno">
      <Page>
        <StudentAssessments />
      </Page>
    </AppShell>
  );
}
