import { createFileRoute } from "@tanstack/react-router";
import { SettingsPage } from "@/components/vyron/SettingsPage";
import { meta } from "@/components/vyron/meta";

export const Route = createFileRoute("/_authenticated/admin/configuracoes")({
  head: () => meta("Configurações — Admin", "Preferências e segurança da conta."),
  component: () => <SettingsPage role="admin" />,
});
