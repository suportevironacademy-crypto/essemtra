import { createFileRoute } from "@tanstack/react-router";
import { SupportTickets } from "@/components/vyron/ai/SupportTickets";
import { useAccount } from "@/components/vyron/AuthProvider";
import { meta } from "@/components/vyron/meta";
export const Route = createFileRoute("/_authenticated/atendimentos")({
  head: () => meta("Meus atendimentos", "Chamados e respostas confirmadas na plataforma."),
  component: TicketsRoute,
});
function TicketsRoute() {
  const { account } = useAccount();
  return (
    <SupportTickets
      role={
        account?.roles.includes("admin")
          ? "admin"
          : account?.roles.includes("professor")
            ? "professor"
            : "aluno"
      }
    />
  );
}
