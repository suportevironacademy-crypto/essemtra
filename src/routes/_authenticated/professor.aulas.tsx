import { createFileRoute } from "@tanstack/react-router";
import { TeacherVideoGallery } from "@/components/vyron/academy/TeacherVideoGallery";
import { meta } from "@/components/vyron/meta";
export const Route = createFileRoute("/_authenticated/professor/aulas")({
  head: () =>
    meta(
      "Minhas videoaulas — Professor",
      "Suas aulas gravadas com capa, nível e estado de publicação.",
    ),
  component: () => <TeacherVideoGallery />,
});
