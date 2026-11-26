import { createFileRoute } from "@tanstack/react-router";
import { LessonWatchPage } from "@/components/vyron/academy/LessonWatchPage";
import { meta } from "@/components/vyron/meta";

export const Route = createFileRoute("/_authenticated/aula/$id")({
  head: () => meta("Aula", "Assista à videoaula e registre seu progresso na ESSENTRA."),
  component: LessonRoute,
});

function LessonRoute() {
  const { id } = Route.useParams();
  return <LessonWatchPage lessonId={id} />;
}
