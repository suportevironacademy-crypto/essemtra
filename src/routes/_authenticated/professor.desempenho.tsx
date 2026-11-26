import { createFileRoute } from "@tanstack/react-router";
import { SectionPage, sections } from "@/components/vyron/sections";
import { meta } from "@/components/vyron/meta";

export const Route = createFileRoute("/_authenticated/professor/desempenho")({
  head: () =>
    meta(
      sections["professor/desempenho"].title + " — Professor",
      sections["professor/desempenho"].sub,
    ),
  component: () => <SectionPage role="professor" id="professor/desempenho" />,
});
