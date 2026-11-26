import { createFileRoute } from "@tanstack/react-router";
import { TeacherDashboard } from "@/components/vyron/academy/TeacherStudents";
import { meta } from "@/components/vyron/meta";
export const Route = createFileRoute("/_authenticated/professor/")({
  head: () => meta("Painel do professor", "Dados dos cursos e turmas atribuídos à sua conta."),
  component: () => <TeacherDashboard />,
});
