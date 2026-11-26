import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const getAccount = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const [profile, roles] = await Promise.all([
      context.supabase
        .from("profiles")
        .select("display_name,avatar_url,preferences")
        .eq("id", context.userId)
        .single(),
      context.supabase.from("user_roles").select("role").eq("user_id", context.userId),
    ]);
    if (profile.error || roles.error) throw new Error("Não foi possível carregar sua conta.");
    return {
      id: context.userId,
      profile: profile.data,
      roles: (roles.data ?? []).map((r) => r.role),
    };
  });
