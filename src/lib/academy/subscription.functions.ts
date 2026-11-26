import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { apiResult } from "@/lib/ai/errors";

export const getStudentSubscriptionFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) =>
    apiResult(async () => {
      const { actorFromContext } = await import("@/lib/ai/policy.server");
      const { getStudentSubscription } = await import("./subscription.server");
      return getStudentSubscription({
        actor: await actorFromContext(context),
        supabase: context.supabase,
        execution: { mode: "session" },
      });
    }),
  );
