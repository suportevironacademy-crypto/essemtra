import { createFileRoute } from "@tanstack/react-router";
import { AdminOverview } from "@/components/vyron/academy/AdminOverview";
import { meta } from "@/components/vyron/meta";
export const Route = createFileRoute("/_authenticated/admin/")({
  head: () => meta("Painel administrativo", "Cadastros e atividade persistidos na plataforma."),
  component: AdminOverview,
});
