import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { AiSearchPage } from "@/components/vyron/ai/AiSearchPage";
import { meta } from "@/components/vyron/meta";
export const Route = createFileRoute("/_authenticated/admin/busca")({
  validateSearch: z.object({ q: z.string().max(2000).optional() }),
  head: () => meta("Busca — Administração", "Busca em aulas e materiais oficiais."),
  component: SearchRoute,
});
function SearchRoute() {
  return <AiSearchPage role="admin" initialQuery={Route.useSearch().q ?? ""} />;
}
