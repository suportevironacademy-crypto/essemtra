import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { AppShell, Page } from "@/components/vyron/AppShell";
import { StudentAssessments } from "@/components/vyron/StudentAssessments";
import { meta } from "@/components/vyron/meta";
export const Route = createFileRoute("/_authenticated/avaliacoes/$id/resultado")({
  head: () =>
    meta("Resultado da avaliação", "Entrega confirmada e resultado liberado pelo professor."),
  validateSearch: z.object({ attemptId: z.string().uuid().optional() }),
  component: Resultado,
});
function Resultado() {
  const { id } = Route.useParams(),
    { attemptId } = Route.useSearch();
  return (
    <AppShell role="aluno">
      <Page>
        <StudentAssessments initialId={id} initialAttemptId={attemptId} />
      </Page>
    </AppShell>
  );
}
