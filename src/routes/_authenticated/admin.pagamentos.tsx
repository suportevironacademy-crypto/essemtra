import { createFileRoute } from "@tanstack/react-router";
import { SectionPage, sections } from "@/components/vyron/sections";
import { meta } from "@/components/vyron/meta";

export const Route = createFileRoute("/_authenticated/admin/pagamentos")({
  head: () =>
    meta(sections["admin/pagamentos"].title + " — Admin", sections["admin/pagamentos"].sub),
  component: () => <SectionPage role="admin" id="admin/pagamentos" />,
});
