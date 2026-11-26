import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { z } from "zod";
import { PlatformAssistant } from "@/components/vyron/ai/PlatformAssistant";
import { meta } from "@/components/vyron/meta";
export const Route = createFileRoute("/_authenticated/assistente")({
  validateSearch: z.object({
    conversationId: z.string().uuid().optional(),
    helpId: z.string().uuid().optional(),
    courseId: z.string().uuid().optional(),
    lessonId: z.string().uuid().optional(),
    role: z.enum(["aluno", "professor", "admin"]).optional(),
  }),
  head: () =>
    meta("Assistente da plataforma", "Ajuda oficial e atendimento com contexto autorizado."),
  component: AssistantRoute,
});
function AssistantRoute() {
  const search = Route.useSearch(),
    navigate = useNavigate();
  return (
    <PlatformAssistant
      {...(search.conversationId ? { conversationId: search.conversationId } : {})}
      {...(search.helpId ? { helpId: search.helpId } : {})}
      {...(search.role ? { role: search.role } : {})}
      scope={{
        lessonIds: search.lessonId ? [search.lessonId] : [],
        ...(search.courseId ? { courseId: search.courseId } : {}),
      }}
      onConversation={(id) => {
        void navigate({
          to: "/assistente",
          search: { ...search, conversationId: id },
          replace: true,
        });
      }}
      onNewConversation={() => {
        void navigate({
          to: "/assistente",
          search: {
            ...(search.role ? { role: search.role } : {}),
            ...(search.courseId ? { courseId: search.courseId } : {}),
            ...(search.lessonId ? { lessonId: search.lessonId } : {}),
          },
          replace: true,
        });
      }}
    />
  );
}
