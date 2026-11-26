import { createFileRoute } from "@tanstack/react-router";
import { LoginScreen } from "@/components/vyron/LoginScreen";
import { meta } from "@/components/vyron/meta";
export const Route = createFileRoute("/auth")({
  head: () => meta("Login", "Entre na ESSENTRA com sua conta para continuar sua jornada."),
  component: LoginScreen,
});
