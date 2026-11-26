import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { AiSearchPage } from "@/components/vyron/ai/AiSearchPage";
import { meta } from "@/components/vyron/meta";
export const Route = createFileRoute("/_authenticated/professor/busca")({
  validateSearch: z.object({ q: z.string().max(2000).optional() }),
  head: () => meta("Busca — Professor", "Busca nas fontes oficiais autorizadas."),
  component: SearchRoute,
});
function SearchRoute() {
  return <AiSearchPage role="professor" initialQuery={Route.useSearch().q ?? ""} />;
}
