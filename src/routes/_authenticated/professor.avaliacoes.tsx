import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { AppShell } from "@/components/vyron/AppShell";
import {
  AssessmentWorkspace,
  assessmentWorkspaceSearchSchema,
} from "@/components/vyron/AssessmentWorkspace";
import { meta } from "@/components/vyron/meta";
export const Route = createFileRoute("/_authenticated/professor/avaliacoes")({
  head: () =>
    meta(
      "Avaliações e Exercícios — Professor",
      "Crie, ajuste e disponibilize avaliações e exercícios em um único editor A4.",
    ),
  validateSearch: (search) => assessmentWorkspaceSearchSchema.parse(search),
  component: AssessmentPage,
});
function AssessmentPage() {
  const initial = Route.useSearch(),
    navigate = useNavigate();
  return (
    <AppShell role="professor">
      <AssessmentWorkspace
        initial={initial}
        onNavigate={(search) => {
          void navigate({ to: "/professor/avaliacoes", search, replace: true });
        }}
      />
    </AppShell>
  );
}
