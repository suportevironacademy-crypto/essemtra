import { createFileRoute } from "@tanstack/react-router";
import { AppShell, Page } from "@/components/vyron/AppShell";
import { PageHead, Panel } from "@/components/vyron/ui";
import { meta } from "@/components/vyron/meta";

export const Route = createFileRoute("/_authenticated/admin/comunidade")({
  head: () => meta("Admin · Comunidade", "Modere a comunidade ESSENTRA."),
  component: AdminCommunityPage,
});

function AdminCommunityPage() {
  return (
    <AppShell role="admin">
      <Page>
        <PageHead
          title="Comunidade"
          sub="Modere publicações, comentários e denúncias com as regras de acolhimento ESSENTRA."
        />
        <Panel title="Moderação">
          <div className="space-y-3 text-sm">
            <p className="text-muted-foreground">
              As tabelas de posts, comentários, curtidas e denúncias já estão protegidas por RLS na
              migration ESSENTRA. Depois de aplicar a migration, esta área receberá a fila de
              denúncias e ações de ocultar/restaurar conteúdo.
            </p>
            <div className="rounded-lg border border-primary/25 bg-primary/5 p-4 text-xs text-muted-foreground">
              <strong className="text-primary">Privacidade:</strong> diários emocionais e
              conversas com a EVA nunca aparecem nesta fila e não são acessíveis pela moderação
              comum.
            </div>
          </div>
        </Panel>
      </Page>
    </AppShell>
  );
}
