import { createFileRoute } from "@tanstack/react-router";
import { SupportTickets } from "@/components/vyron/ai/SupportTickets";
import { meta } from "@/components/vyron/meta";
export const Route = createFileRoute("/_authenticated/admin/atendimentos")({
  head: () =>
    meta("Atendimentos — Administração", "Fila de chamados confirmados e histórico compartilhado."),
  component: () => <SupportTickets role="admin" />,
});
