import { createFileRoute } from "@tanstack/react-router";
import { SectionPage, sections } from "@/components/vyron/sections";
import { meta } from "@/components/vyron/meta";

export const Route = createFileRoute("/_authenticated/professor/relatorios")({
  head: () =>
    meta(
      sections["professor/relatorios"].title + " — Professor",
      sections["professor/relatorios"].sub,
    ),
  component: () => <SectionPage role="professor" id="professor/relatorios" />,
});
