import { createFileRoute } from "@tanstack/react-router";
import { StudentPlans } from "@/components/vyron/academy/StudentSubscription";
import { meta } from "@/components/vyron/meta";
export const Route = createFileRoute("/_authenticated/planos")({
  head: () => meta("Planos", "Conheça os detalhes dos planos vinculados à sua conta."),
  component: StudentPlans,
});
