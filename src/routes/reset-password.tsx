import { createFileRoute } from "@tanstack/react-router";
import { LoginScreen } from "@/components/vyron/LoginScreen";
import { meta } from "@/components/vyron/meta";
export const Route = createFileRoute("/reset-password")({
  head: () => meta("Redefinir senha", "Defina uma nova senha para sua conta ESSENTRA."),
  component: () => <LoginScreen initialMode="reset" />,
});
