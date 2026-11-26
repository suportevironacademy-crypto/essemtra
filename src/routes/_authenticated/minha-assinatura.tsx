import { createFileRoute } from "@tanstack/react-router";
import { StudentSubscription } from "@/components/vyron/academy/StudentSubscription";
import { meta } from "@/components/vyron/meta";
export const Route = createFileRoute("/_authenticated/minha-assinatura")({
  head: () =>
    meta(
      "Minha assinatura",
      "Seu plano e as informações registradas da sua assinatura VYRON Academy.",
    ),
  component: StudentSubscription,
});
