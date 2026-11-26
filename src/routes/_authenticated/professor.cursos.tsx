import { createFileRoute } from "@tanstack/react-router";
import { CatalogAdmin } from "@/components/vyron/academy/CatalogAdmin";
import { meta } from "@/components/vyron/meta";
export const Route = createFileRoute("/_authenticated/professor/cursos")({
  head: () =>
    meta("Cursos atribuídos — Professor", "Conteúdo oficial e dados registrados na plataforma."),
  component: () => <CatalogAdmin role="professor" />,
});
