import { createFileRoute } from "@tanstack/react-router";
import { AiKnowledgePanel } from "@/components/vyron/ai/AiKnowledgePanel";
import { meta } from "@/components/vyron/meta";
export const Route = createFileRoute("/_authenticated/professor/materiais")({
  head: () =>
    meta("Materiais oficiais — Professor", "Conteúdo oficial e dados registrados na plataforma."),
  component: () => <AiKnowledgePanel role="professor" />,
});
