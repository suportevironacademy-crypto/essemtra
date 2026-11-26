import { createFileRoute } from "@tanstack/react-router";
import { LoginScreen } from "@/components/vyron/LoginScreen";
import { meta } from "@/components/vyron/meta";
export const Route = createFileRoute("/")({
  head: () =>
    meta("Login do Aluno", "Acesse sua conta ESSENTRA e continue sua jornada de reconstrução."),
  component: LoginScreen,
});
