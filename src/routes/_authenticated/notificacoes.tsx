import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { listNotificationsFn, markNotificationReadFn } from "@/lib/essentra.functions";
import { meta } from "@/components/vyron/meta";
import { Bell, Check } from "lucide-react";

export const Route = createFileRoute("/_authenticated/notificacoes")({
  head: () => meta("Notificações", "Acompanhe as novidades da sua jornada ESSENTRA."),
  component: NotificationsPage,
});

function NotificationsPage() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["essentra-notifications-page"],
    queryFn: () => listNotificationsFn({ data: { unreadOnly: false } }),
  });
  const markRead = useMutation({
    mutationFn: (id: string) => markNotificationReadFn({ data: { id } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["essentra-notifications-page"] }),
  });
  const notifications = query.data?.ok ? query.data.data : [];

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-6">
      <header>
        <h1 className="font-display text-3xl font-bold text-white">Notificações</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Novas aulas, atividades e momentos importantes da sua jornada.
        </p>
      </header>
      {query.isLoading && <p className="text-sm text-muted-foreground">Carregando…</p>}
      {!query.isLoading && notifications.length === 0 && (
        <div className="rounded-xl border border-border bg-card p-10 text-center">
          <Bell className="mx-auto h-8 w-8 text-primary/60" />
          <p className="mt-3 text-sm text-muted-foreground">Você está em dia.</p>
        </div>
      )}
      <div className="space-y-2">
        {notifications.map((notification) => (
          <button
            key={notification.id}
            onClick={() => !notification.readAt && markRead.mutate(notification.id)}
            className={`flex w-full items-start gap-3 rounded-xl border p-4 text-left transition hover:border-primary/50 ${
              notification.readAt ? "border-border bg-card opacity-65" : "border-primary/40 bg-primary/5"
            }`}
          >
            <Bell className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold text-white">{notification.title}</span>
              {notification.body && <span className="mt-1 block text-xs text-muted-foreground">{notification.body}</span>}
              <span className="mt-2 block text-[10px] text-muted-foreground">
                {new Date(notification.createdAt).toLocaleString("pt-BR")}
              </span>
            </span>
            {!notification.readAt && <Check className="h-4 w-4 text-primary" aria-label="Marcar como lida" />}
          </button>
        ))}
      </div>
    </div>
  );
}
