import { createFileRoute } from "@tanstack/react-router";
import { SettingsPage } from "@/components/vyron/SettingsPage";
import { meta } from "@/components/vyron/meta";

export const Route = createFileRoute("/_authenticated/configuracoes")({
  head: () => meta("Configurações", "Notificações, preferências e segurança da sua conta."),
  component: () => <SettingsPage role="aluno" />,
});
