import { createFileRoute } from "@tanstack/react-router";
import { StudentHome } from "@/components/vyron/academy/StudentHome";
import { meta } from "@/components/vyron/meta";

export const Route = createFileRoute("/_authenticated/inicio")({
  head: () => meta("Início", "Dashboard da aluna na plataforma ESSENTRA."),
  component: () => <StudentHome />,
});