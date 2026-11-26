import { createFileRoute } from "@tanstack/react-router";
import { SectionPage, sections } from "@/components/vyron/sections";
import { meta } from "@/components/vyron/meta";

export const Route = createFileRoute("/_authenticated/admin/avaliacoes")({
  head: () =>
    meta(sections["admin/avaliacoes"].title + " — Admin", sections["admin/avaliacoes"].sub),
  component: () => <SectionPage role="admin" id="admin/avaliacoes" />,
});
