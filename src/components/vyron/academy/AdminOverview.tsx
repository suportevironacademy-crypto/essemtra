import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { AppShell, Page } from "../AppShell";
import { useAccount } from "../AuthProvider";
import { PageHead, Panel } from "../ui";
import { Button } from "@/components/ui/button";
import { getAcademyOverviewFn } from "@/lib/academy/catalog.functions";
export function AdminOverview() {
  const { account } = useAccount(),
    allowed = !!account?.roles.includes("admin");
  const result = useQuery({
    queryKey: ["academy-overview", account?.id],
    enabled: allowed,
    retry: false,
    queryFn: async () => {
      const response = await getAcademyOverviewFn();
      if (!response.ok) throw Error(response.message);
      return response.data;
    },
  });
  if (!allowed) return <p role="alert">Acesso restrito à administração.</p>;
  return (
    <AppShell role="admin">
      <Page>
        <PageHead
          title="Visão geral da VYRON"
          sub="Cadastros persistidos na plataforma. Atualize para consultar as alterações recentes."
        >
          <Button
            variant="outline"
            disabled={result.isFetching}
            onClick={() => void result.refetch()}
          >
            Atualizar visão geral
          </Button>
          <Button asChild>
            <Link to="/admin/alunos">Gerenciar alunos</Link>
          </Button>
        </PageHead>
        {result.isPending && <p role="status">Consultando registros…</p>}
        {result.error && (
          <p role="alert">Não foi possível consultar os registros. Tente atualizar.</p>
        )}
        {result.data && (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Panel title="Alunos cadastrados">
              <p className="text-2xl font-semibold">
                {result.data.students.toLocaleString("pt-BR")}
              </p>
            </Panel>
            <Panel title="Professores cadastrados">
              <p className="text-2xl font-semibold">
                {result.data.teachers.toLocaleString("pt-BR")}
              </p>
            </Panel>
            <Panel title="Cursos cadastrados">
              <p className="text-2xl font-semibold">
                {result.data.courses.toLocaleString("pt-BR")}
              </p>
              <p className="mt-2 text-sm text-muted-foreground">
                {result.data.publishedLessons.toLocaleString("pt-BR")} aulas publicadas
              </p>
            </Panel>
            <Panel title="Matrículas ativas no período">
              <p className="text-2xl font-semibold">
                {result.data.activeEnrollments.toLocaleString("pt-BR")}
              </p>
            </Panel>
          </div>
        )}
        <div className="grid gap-4 md:grid-cols-2">
          <Panel title="Financeiro">
            <p className="text-sm text-muted-foreground">Faturamento não registrado nesta fonte.</p>
          </Panel>
          <Panel title="Presença">
            <p className="text-sm text-muted-foreground">Presença online não registrada.</p>
          </Panel>
        </div>
        <Panel title="Operação da plataforma">
          <div className="flex flex-wrap gap-3">
            <Button asChild variant="outline">
              <Link to="/admin/cursos">Cursos e matrículas</Link>
            </Button>
            <Button asChild variant="outline">
              <Link to="/admin/ia">Configuração e consumo da IA</Link>
            </Button>
            <Button asChild variant="outline">
              <Link to="/atividade">Tarefas e notificações</Link>
            </Button>
            <Button asChild variant="outline">
              <Link to="/admin/atendimentos">Atendimentos humanos</Link>
            </Button>
          </div>
        </Panel>
      </Page>
    </AppShell>
  );
}
