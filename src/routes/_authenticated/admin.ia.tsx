import { createFileRoute } from "@tanstack/react-router";
import { AiAdminPage } from "@/components/vyron/ai/AiAdminPage";
import { meta } from "@/components/vyron/meta";

export const Route = createFileRoute("/_authenticated/admin/ia")({
  head: () =>
    meta(
      "Configuração da IA — Admin",
      "Configuração, permissões e consumo da inteligência artificial.",
    ),
  component: AiAdminPage,
});
