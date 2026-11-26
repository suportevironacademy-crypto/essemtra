import { createFileRoute } from "@tanstack/react-router";
import { PlanManager } from "@/components/vyron/academy/PlanManager";
import { meta } from "@/components/vyron/meta";
export const Route = createFileRoute("/_authenticated/admin/planos")({
  head: () => meta("Planos — Admin", "Conteúdo oficial e dados registrados na plataforma."),
  component: () => <PlanManager />,
});
