import { createFileRoute } from "@tanstack/react-router";
import { StudentCoursePage } from "@/components/vyron/academy/StudentCatalog";
import { meta } from "@/components/vyron/meta";
export const Route = createFileRoute("/_authenticated/progresso")({
  head: () => meta("Meu progresso", "Conteúdo oficial e dados registrados na plataforma."),
  component: () => <StudentCoursePage progressOnly />,
});
