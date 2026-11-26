import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { TeacherStudents } from "@/components/vyron/academy/TeacherStudents";
import { meta } from "@/components/vyron/meta";
export const Route = createFileRoute("/_authenticated/professor/alunos/$id")({
  validateSearch: z.object({ courseId: z.string().uuid().optional() }),
  head: () => meta("Perfil do aluno", "Matrículas e conclusões confirmadas do aluno."),
  component: ProfileRoute,
});
function ProfileRoute() {
  const { id } = Route.useParams();
  const { courseId } = Route.useSearch();
  return <TeacherStudents studentId={id} {...(courseId ? { initialCourseId: courseId } : {})} />;
}
