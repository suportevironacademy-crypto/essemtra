import { createFileRoute } from "@tanstack/react-router";
import { LiveLessonRoom } from "@/components/vyron/academy/LiveLessons";
import { meta } from "@/components/vyron/meta";
export const Route = createFileRoute("/_authenticated/sala/$id")({
  head: () => meta("Aula ao vivo", "Encontro e atividades oficiais da aula."),
  component: Sala,
});
function Sala() {
  const { id } = Route.useParams();
  return <LiveLessonRoom id={id} />;
}
