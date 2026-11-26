import { createFileRoute } from "@tanstack/react-router";
import { TeacherStudents } from "@/components/vyron/academy/TeacherStudents";
import { meta } from "@/components/vyron/meta";
export const Route = createFileRoute("/_authenticated/professor/alunos/")({
  head: () => meta("Alunos das minhas turmas", "Dados dos cursos e turmas atribuídos à sua conta."),
  component: () => <TeacherStudents />,
});
