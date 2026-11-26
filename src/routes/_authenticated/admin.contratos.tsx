import { createFileRoute } from "@tanstack/react-router";
import { SectionPage, sections } from "@/components/vyron/sections";
import { meta } from "@/components/vyron/meta";

export const Route = createFileRoute("/_authenticated/admin/contratos")({
  head: () => meta(sections["admin/contratos"].title + " — Admin", sections["admin/contratos"].sub),
  component: () => <SectionPage role="admin" id="admin/contratos" />,
});
