import { createFileRoute } from "@tanstack/react-router";
import { TeacherLiveRooms } from "@/components/vyron/academy/TeacherLiveRooms";
import { meta } from "@/components/vyron/meta";
export const Route = createFileRoute("/_authenticated/professor/aulas-ao-vivo")({
  head: () =>
    meta(
      "Aulas ao vivo — Professor",
      "Suas aulas agendadas, alunos confirmados e abertura da sala.",
    ),
  component: () => <TeacherLiveRooms />,
});
