import { createFileRoute } from "@tanstack/react-router";
import { SectionPage, sections } from "@/components/vyron/sections";
import { meta } from "@/components/vyron/meta";

export const Route = createFileRoute("/_authenticated/professor/agenda")({
  head: () =>
    meta(sections["professor/agenda"].title + " — Professor", sections["professor/agenda"].sub),
  component: () => <SectionPage role="professor" id="professor/agenda" />,
});
