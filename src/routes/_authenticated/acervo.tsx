import { createFileRoute } from "@tanstack/react-router";
import { LegacyCatalog } from "@/components/vyron/academy/LegacyCatalog";
import { meta } from "@/components/vyron/meta";
export const Route = createFileRoute("/_authenticated/acervo")({
  head: () =>
    meta(
      "Acervo anterior",
      "Cursos, aulas, matrículas e conclusões anteriores preservados na plataforma.",
    ),
  component: LegacyCatalog,
});
