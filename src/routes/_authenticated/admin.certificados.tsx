import { createFileRoute } from "@tanstack/react-router";
import { SectionPage, sections } from "@/components/vyron/sections";
import { meta } from "@/components/vyron/meta";

export const Route = createFileRoute("/_authenticated/admin/certificados")({
  head: () =>
    meta(sections["admin/certificados"].title + " — Admin", sections["admin/certificados"].sub),
  component: () => <SectionPage role="admin" id="admin/certificados" />,
});
