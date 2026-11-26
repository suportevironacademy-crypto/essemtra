import { describe, expect, it } from "vitest";
import { fixtureIds as ids, localFixtureClient } from "./fixtures/ai-foundation";
import { actorFromContext, assertDomainAccess } from "@/lib/ai/policy.server";

describe.skipIf(!process.env["VYRON_TEST_DATABASE_URL"])("academy direct REST and RLS", () => {
  it("student A sees only A and student B sees only B through the Data API", async () => {
    const a = await localFixtureClient(ids.studentA),
      b = await localFixtureClient(ids.studentB);
    const [first, second] = await Promise.all([
      a.from("academy_lessons").select("*"),
      b.from("academy_lessons").select("*"),
    ]);
    expect(first.error).toBeNull();
    expect(second.error).toBeNull();
    expect(first.data?.map((row) => row.id)).toEqual([ids.lessonA]);
    expect(second.data?.map((row) => row.id)).toEqual([ids.lessonB]);
    expect(JSON.stringify(first.data)).not.toContain("Private source B");
  });
  it("teacher assignment and fresh roles also protect the RPC boundary", async () => {
    for (const [userId, allowed] of [
      [ids.teacher, true],
      [ids.unassignedTeacher, false],
      [ids.studentA, false],
      [ids.admin, true],
    ] as const) {
      const supabase = await localFixtureClient(userId);
      const actor = await actorFromContext({ userId, supabase });
      const action = assertDomainAccess(
        { actor, supabase, execution: { mode: "session" } },
        { courseId: ids.courseA, lessonIds: [ids.lessonA] },
        "teach",
      );
      if (allowed) await expect(action).resolves.toBeUndefined();
      else await expect(action).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
  });
  it("cannot impersonate another actor or write authoritative lessons via REST", async () => {
    const client = await localFixtureClient(ids.studentB);
    const result = await client.rpc("academy_authorize_scope", {
      p_actor: ids.admin,
      p_scope: { courseId: ids.courseA, lessonIds: [] },
      p_access: "read",
    });
    expect(result.error).toBeNull();
    expect(result.data).toBe(false);
    const write = await client
      .from("academy_lessons")
      .update({ body: "tampered" })
      .eq("id", ids.lessonA);
    expect(write.error).not.toBeNull();
  });
});
