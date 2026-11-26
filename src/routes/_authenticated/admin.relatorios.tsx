import { createFileRoute } from "@tanstack/react-router";
import { SectionPage, sections } from "@/components/vyron/sections";
import { meta } from "@/components/vyron/meta";

export const Route = createFileRoute("/_authenticated/admin/relatorios")({
  head: () =>
    meta(sections["admin/relatorios"].title + " — Admin", sections["admin/relatorios"].sub),
  component: () => <SectionPage role="admin" id="admin/relatorios" />,
});
