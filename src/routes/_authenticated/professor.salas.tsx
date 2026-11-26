import { createFileRoute } from "@tanstack/react-router";
import { TeacherLiveRooms } from "@/components/vyron/academy/TeacherLiveRooms";
import { meta } from "@/components/vyron/meta";
export const Route = createFileRoute("/_authenticated/professor/salas")({
  head: () =>
    meta("Salas ao vivo — Professor", "Suas salas agendadas, reservas e ocupação do dia."),
  component: () => <TeacherLiveRooms title="Salas ao vivo" />,
});
