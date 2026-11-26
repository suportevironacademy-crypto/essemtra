import { createFileRoute } from "@tanstack/react-router";
import { AppShell, Page } from "@/components/vyron/AppShell";
import { useAccount } from "@/components/vyron/AuthProvider";
import { AiActivityCenter } from "@/components/vyron/ai/AiActivityCenter";
import { PageHead } from "@/components/vyron/ui";
import { meta } from "@/components/vyron/meta";
export const Route = createFileRoute("/_authenticated/atividade")({
  head: () =>
    meta("Atividades e notificações", "Acompanhe tarefas persistidas e resultados para revisão."),
  component: ActivityRoute,
});
function ActivityRoute() {
  const { account } = useAccount();
  const role = account?.roles.includes("admin")
    ? "admin"
    : account?.roles.includes("professor")
      ? "professor"
      : "aluno";
  return (
    <AppShell role={role}>
      <Page>
        <PageHead
          title="Atividades e notificações"
          sub="Continue navegando enquanto o trabalho é processado. Os resultados ficam salvos na plataforma."
        />
        <AiActivityCenter />
      </Page>
    </AppShell>
  );
}
