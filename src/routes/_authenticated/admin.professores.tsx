import { createFileRoute } from "@tanstack/react-router";
import { PeopleManager } from "@/components/vyron/academy/PeopleManager";
import { meta } from "@/components/vyron/meta";
export const Route = createFileRoute("/_authenticated/admin/professores")({
  head: () => meta("Professores — Admin", "Conteúdo oficial e dados registrados na plataforma."),
  component: () => <PeopleManager role="professor" />,
});
