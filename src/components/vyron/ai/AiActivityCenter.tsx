import { useEffect, useState } from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Bell } from "lucide-react";
import { useAccount } from "../AuthProvider";
import { Button } from "@/components/ui/button";
import { Panel } from "../ui";
import {
  listAiActivityFn,
  markAiNotificationReadFn,
  recoverPendingAiEventsFn,
} from "@/lib/ai.functions";
import { AiJobStatus } from "./AiJobStatus";
import type { ActivityPage } from "@/lib/ai/activity-contracts";
async function loadActivity(cursor?: string, limit = 20): Promise<ActivityPage> {
  const result = await listAiActivityFn({ data: { limit, ...(cursor ? { cursor } : {}) } });
  if (!result.ok) throw Error(result.message);
  return result.data;
}
const eventNames = {
  lesson_published: "Aula publicada",
  live_lesson_ended: "Aula ao vivo encerrada",
  attempt_submitted: "Avaliação entregue",
};
const eventStates = {
  pending: "Aguardando processamento",
  dispatching: "Preparando tarefa",
  dispatched: "Tarefa criada",
  skipped: "Automação não executada",
  needs_content: "Conteúdo oficial necessário",
  failed: "Não foi possível criar a tarefa",
  cancelled: "Automação cancelada",
};
export function AiNotificationBell() {
  const { account } = useAccount();
  const { data } = useQuery({
    queryKey: ["ai-activity-count", account?.id],
    enabled: !!account,
    queryFn: () => loadActivity(undefined, 1),
    refetchInterval: 30000,
    retry: false,
  });
  const count = data?.unreadCount;
  return (
    <Link
      to="/atividade"
      aria-label={
        count === undefined
          ? "Atividades e notificações"
          : `Atividades e notificações: ${count} não lidas`
      }
      className="relative inline-flex min-h-10 min-w-10 items-center justify-center rounded-md hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Bell className="h-5 w-5" strokeWidth={1.6} />
      {count !== undefined && count > 0 && (
        <span className="absolute -right-1 -top-1 rounded-full bg-primary px-1.5 text-xs text-primary-foreground">
          {count > 99 ? "99+" : count}
        </span>
      )}
    </Link>
  );
}
export function AiActivityCenter() {
  const { account } = useAccount();
  return <ActivityContent key={account?.id ?? "signed-out"} />;
}
function ActivityContent() {
  const { account } = useAccount(),
    client = useQueryClient();
  const [error, setError] = useState<string | null>(null),
    [busy, setBusy] = useState(false);
  const activity = useInfiniteQuery({
    queryKey: ["ai-activity", account?.id],
    enabled: !!account,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => loadActivity(pageParam),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    refetchInterval: 10000,
    retry: false,
  });
  // Opening the center is an explicit recovery surface. Header polling never dispatches work.
  useEffect(() => {
    let active = true;
    if (account?.roles.some((role) => role === "professor" || role === "admin"))
      void recoverPendingAiEventsFn({ data: { limit: 20 } })
        .then((result) => {
          if (active && !result.ok) setError(result.message);
          if (active && result.ok) void activity.refetch();
        })
        .catch(() => {
          if (active)
            setError("Não foi possível retomar as automações. Tente atualizar as atividades.");
        });
    return () => {
      active = false;
    };
  }, [account?.id]);
  const mark = async (id: string) => {
    setBusy(true);
    setError(null);
    try {
      const result = await markAiNotificationReadFn({ data: { id } });
      if (!result.ok) {
        setError(result.message);
        return;
      }
      await Promise.all([
        activity.refetch(),
        client.invalidateQueries({ queryKey: ["ai-activity-count", account?.id] }),
      ]);
    } catch {
      setError("Não foi possível confirmar a leitura.");
    } finally {
      setBusy(false);
    }
  };
  const items = activity.data?.pages.flatMap((page) => page.items) ?? [];
  const unique = items.filter(
    (item, index) =>
      items.findIndex((other) => other.kind === item.kind && other.id === item.id) === index,
  );
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {activity.data
            ? `${activity.data.pages[0]?.unreadCount ?? 0} notificações não lidas`
            : "Consultando atividades…"}
        </p>
        <Button
          type="button"
          variant="outline"
          disabled={activity.isFetching}
          onClick={() => void activity.refetch()}
        >
          Atualizar atividades
        </Button>
      </div>
      {(error || activity.error) && (
        <p role="alert" className="text-sm text-destructive">
          {error ?? "Não foi possível consultar as atividades. Tente novamente."}
        </p>
      )}
      {!activity.isPending && !activity.error && unique.length === 0 && (
        <Panel title="Nenhuma atividade registrada">
          <p className="text-sm text-muted-foreground">
            As tarefas e os resultados autorizados para sua conta aparecerão aqui.
          </p>
        </Panel>
      )}
      {unique.map((item) => (
        <article
          key={`${item.kind}:${item.id}`}
          className="min-w-0 rounded-lg border border-border bg-card p-4"
        >
          <p className="mb-2 text-xs text-muted-foreground">
            {new Date(item.createdAt).toLocaleString("pt-BR")}
          </p>
          {item.kind === "notification" ? (
            <div className="space-y-3">
              <h2 className="font-semibold">{item.notification.title}</h2>
              <p className="text-sm">{item.notification.message}</p>
              <div className="flex flex-wrap gap-2">
                {item.notification.url && (
                  <Button asChild variant="outline">
                    <a href={item.notification.url}>Abrir resultado</a>
                  </Button>
                )}
                {item.notification.readAt ? (
                  <span className="self-center text-xs text-muted-foreground">Lida</span>
                ) : (
                  <Button disabled={busy} variant="outline" onClick={() => void mark(item.id)}>
                    Marcar como lida
                  </Button>
                )}
              </div>
            </div>
          ) : item.kind === "job" ? (
            <AiJobStatus jobId={item.job.id} />
          ) : (
            <div className="space-y-2">
              <h2 className="font-semibold">{eventNames[item.event.type]}</h2>
              <p className="text-sm">
                {eventStates[item.event.status]} · versão {item.event.entityVersion}
              </p>
              {item.event.status === "skipped" && (
                <p className="text-xs text-muted-foreground">
                  A automação estava desativada, indisponível ou não era necessária quando o evento
                  ocorreu. A geração manual continua sujeita às permissões atuais.
                </p>
              )}
              {item.event.status === "needs_content" && (
                <p className="text-sm">
                  Cadastre uma fonte oficial legível e solicite a geração manual.
                </p>
              )}
            </div>
          )}
        </article>
      ))}
      {activity.hasNextPage && (
        <Button
          variant="outline"
          disabled={activity.isFetchingNextPage}
          onClick={() => void activity.fetchNextPage()}
        >
          Carregar atividades anteriores
        </Button>
      )}
    </div>
  );
}
