import { createFileRoute } from "@tanstack/react-router";
import { AppShell, Page } from "@/components/vyron/AppShell";
import { StudentAssessments } from "@/components/vyron/StudentAssessments";
import { meta } from "@/components/vyron/meta";
export const Route = createFileRoute("/_authenticated/prova/$id")({
  head: () =>
    meta(
      "Responder avaliação e exercício",
      "Responda e finalize a avaliação dentro da VYRON Academy.",
    ),
  component: AssessmentPage,
});
function AssessmentPage() {
  const { id } = Route.useParams();
  return (
    <AppShell role="aluno">
      <Page>
        <StudentAssessments initialId={id} />
      </Page>
    </AppShell>
  );
}
