import { describe, expect, it, vi } from "vitest";
import { Route } from "@/routes/_authenticated/route";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getUser: async () => ({ data: { user: { id: "account-a" } }, error: null }) },
  },
}));
vi.mock("@/lib/account.functions", () => ({
  getAccount: async () => {
    throw new Error("network unavailable");
  },
}));

describe("protected area authorization", () => {
  it("denies the admin page when the role lookup fails", async () => {
    // Catch the actual gate allowing a signed-in user through with unknown roles.
    const gate = Route.options.beforeLoad!;
    await expect(gate({ location: { pathname: "/admin/ia" } } as never)).rejects.toBeDefined();
  });
});
