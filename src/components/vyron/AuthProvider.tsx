import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { useRouter } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { getAccount } from "@/lib/account.functions";
import { setAccountIdentity } from "./store";

type Account = Awaited<ReturnType<typeof getAccount>>;
const AuthContext = createContext<{ account: Account | null; loading: boolean }>({
  account: null,
  loading: true,
});
export const useAccount = () => useContext(AuthContext);

export function AuthProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [account, setAccount] = useState<Account | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    let revision = 0;
    let retries = 0;
    async function refresh() {
      const current = ++revision;
      if (
        localStorage.getItem("vyron-remember") === "false" &&
        !sessionStorage.getItem("vyron-session-tab")
      ) {
        await supabase.auth.signOut();
        if (active) {
          setAccount(null);
          setAccountIdentity(null);
          setLoading(false);
        }
        return;
      }
      const { data } = await supabase.auth.getUser();
      if (!active || current !== revision) return;
      if (!data.user) {
        setAccount(null);
        setAccountIdentity(null);
        setLoading(false);
        return;
      }
      try {
        const next = await getAccount();
        if (active && current === revision) {
          setAccount(next);
          setAccountIdentity(next.id);
          retries = 0;
        }
      } catch {
        if (active && current === revision) {
          setAccount(null);
          setAccountIdentity(null);
          if (retries < 1) {
            retries++;
            window.setTimeout(() => void refresh(), 3000);
          } else setLoading(false);
        }
      } finally {
        if (active && current === revision) setLoading(false);
      }
    }
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (!["SIGNED_IN", "SIGNED_OUT", "USER_UPDATED"].includes(event)) return;
      if (event === "SIGNED_OUT") {
        revision++;
        setAccount(null);
        setAccountIdentity(null);
        setLoading(false);
      } else window.setTimeout(() => void refresh(), 0);
      void router.invalidate();
      if (event !== "SIGNED_OUT") void queryClient.invalidateQueries();
    });
    void refresh();
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [router, queryClient]);
  return <AuthContext.Provider value={{ account, loading }}>{children}</AuthContext.Provider>;
}
