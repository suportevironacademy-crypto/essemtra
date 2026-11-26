import { createFileRoute } from "@tanstack/react-router";
import { meta } from "@/components/vyron/meta";
import { PlatformAssistant } from "@/components/vyron/ai/PlatformAssistant";

export const Route = createFileRoute("/_authenticated/suporte")({
  head: () => meta("Suporte", "Central de atendimento da ESSENTRA."),
  component: SuportePage,
});

function SuportePage() {
  return <PlatformAssistant />;
}
