import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { getAccount } from "@/lib/account.functions";
import { accountHome, canTeach } from "@/lib/auth-model";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async ({ location }) => {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) throw redirect({ to: "/auth" });
    // Sem funções confirmadas, nenhuma área protegida é liberada.
    let account: Awaited<ReturnType<typeof getAccount>> | null = null;
    for (let attempt = 0; attempt < 2 && !account; attempt++) {
      if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 800));
      try {
        account = await getAccount();
      } catch {
        /* nova tentativa */
      }
    }
    if (!account) throw redirect({ to: "/auth" });
    if (
      (location.pathname.startsWith("/admin") && !account.roles.includes("admin")) ||
      (location.pathname.startsWith("/professor") && !canTeach(account.roles))
    )
      throw redirect({ to: accountHome(account.roles) });
  },
  component: Outlet,
});
