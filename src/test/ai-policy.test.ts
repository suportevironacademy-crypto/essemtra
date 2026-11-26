import { describe, expect, it } from "vitest";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import type { AiPolicyContext } from "@/lib/ai/contracts";
import * as policyModule from "@/lib/ai/policy.server";

const account = "00000000-0000-4000-8000-000000000001";
const course = "00000000-0000-4000-8000-000000000010";
const lesson = "00000000-0000-4000-8000-000000000011";

// Supabase is the external boundary. SQL tests exercise its actual RLS/RPC.
function context(roles: string[], allowed: boolean): AiPolicyContext {
  const supabase = createClient<Database>("http://127.0.0.1:54321", "local-test", {
    auth: { persistSession: false },
    global: {
      fetch: async (url, init) => {
        const path = new URL(String(url)).pathname;
        if (path.endsWith("/user_roles")) return Response.json(roles.map((role) => ({ role })));
        if (path.endsWith("/rpc/academy_authorize_scope")) {
          const body = JSON.parse(String(init?.body));
          // A wrongly scoped or impersonated RPC must not pass this boundary.
          return Response.json(
            allowed &&
              body.p_actor === account &&
              body.p_scope.courseId === course &&
              body.p_scope.lessonIds[0] === lesson,
          );
        }
        return Response.json({ message: "Unexpected data access" }, { status: 400 });
      },
    },
  });
  return { actor: { userId: account, roles: ["admin"] }, supabase, execution: { mode: "session" } };
}

async function policy() {
  return policyModule;
}

describe("AI domain authorization", () => {
  it("denies an unassigned teacher even when the caller claims admin", async () => {
    const { assertDomainAccess } = await policy();
    await expect(
      assertDomainAccess(
        context(["professor"], false),
        { courseId: course, lessonIds: [lesson] },
        "teach",
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
  it("allows an assigned teacher in the exact lesson scope", async () => {
    const { assertDomainAccess } = await policy();
    await expect(
      assertDomainAccess(
        context(["professor"], true),
        { courseId: course, lessonIds: [lesson] },
        "teach",
      ),
    ).resolves.toBeUndefined();
  });
  it("does not let a student teach despite a forged context role", async () => {
    const { assertDomainAccess } = await policy();
    await expect(
      assertDomainAccess(
        context(["aluno"], true),
        { courseId: course, lessonIds: [lesson] },
        "teach",
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
  it("fails closed on missing roles and rejects invalid scope IDs", async () => {
    const { actorFromContext, assertDomainAccess } = await policy();
    const ctx = context([], true);
    await expect(
      actorFromContext({ userId: account, supabase: ctx.supabase }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    await expect(
      assertDomainAccess(context(["admin"], true), { lessonIds: ["joao"] }, "read"),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });
  });
  it("blocks admin-only operations when the fresh role is professor", async () => {
    const { authorizeAiAction } = await policy();
    await expect(
      authorizeAiAction(context(["professor"], true), "test_connection", { lessonIds: [] }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
