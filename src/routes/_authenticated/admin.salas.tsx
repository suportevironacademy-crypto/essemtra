import { createFileRoute } from "@tanstack/react-router";
import { SectionPage, sections } from "@/components/vyron/sections";
import { meta } from "@/components/vyron/meta";

export const Route = createFileRoute("/_authenticated/admin/salas")({
  head: () => meta(sections["admin/salas"].title + " — Admin", sections["admin/salas"].sub),
  component: () => <SectionPage role="admin" id="admin/salas" />,
});
