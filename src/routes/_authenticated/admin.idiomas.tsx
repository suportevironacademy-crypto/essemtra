import { createFileRoute } from "@tanstack/react-router";
import { SectionPage, sections } from "@/components/vyron/sections";
import { meta } from "@/components/vyron/meta";

export const Route = createFileRoute("/_authenticated/admin/idiomas")({
  head: () => meta(sections["admin/idiomas"].title + " — Admin", sections["admin/idiomas"].sub),
  component: () => <SectionPage role="admin" id="admin/idiomas" />,
});
