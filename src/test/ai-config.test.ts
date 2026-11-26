import { beforeAll, describe, expect, it } from "vitest";
import {
  configureLocalServerEnvironment,
  fixtureIds as ids,
  localFixtureClient,
} from "./fixtures/ai-foundation";
import { actorFromContext } from "@/lib/ai/policy.server";
import type { AiPolicyContext } from "@/lib/ai/contracts";

async function ctx(userId: string): Promise<AiPolicyContext> {
  const supabase = await localFixtureClient(userId);
  return {
    actor: await actorFromContext({ userId, supabase }),
    supabase,
    execution: { mode: "session" },
  };
}
describe.skipIf(!process.env["VYRON_TEST_DATABASE_URL"])(
  "secure versioned AI configuration",
  () => {
    beforeAll(async () => {
      await configureLocalServerEnvironment();
      const { getAiConfig, saveAiConfig } = await import("@/lib/ai/config.server");
      const admin = await ctx(ids.admin),
        current = await getAiConfig(admin);
      await saveAiConfig(admin, {
        expectedVersion: current.version,
        patch: {
          enabled: false,
          generation: { provider: "lovable", model: "" },
          embeddings: { provider: "openai", model: "", dimension: 0 },
        },
      });
    });
    it("starts disabled, denies students, preserves changes and rejects a stale writer", async () => {
      const { getAiConfig, saveAiConfig } = await import("@/lib/ai/config.server");
      const admin = await ctx(ids.admin);
      const current = await getAiConfig(admin);
      expect(current.enabled).toBe(false);
      await expect(getAiConfig(await ctx(ids.studentA))).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
      const updated = await saveAiConfig(admin, {
        expectedVersion: current.version,
        patch: { behavior: { ...current.behavior, tone: "claro" } },
      });
      expect(updated.version).toBe(current.version + 1);
      expect((await getAiConfig(await ctx(ids.admin))).behavior.tone).toBe("claro");
      await expect(
        saveAiConfig(admin, { expectedVersion: current.version, patch: { enabled: false } }),
      ).rejects.toMatchObject({ code: "CONFLICT" });
      await expect(
        saveAiConfig(admin, { expectedVersion: updated.version, patch: { enabled: true } }),
      ).rejects.toMatchObject({ code: "INVALID_INPUT" });
    });
    it("stores a key in Vault, returns no secret or reference, and tombstones environment fallback on removal", async () => {
      const {
        getAiConfig,
        saveAiConfig,
        replaceProviderSecret,
        removeProviderSecret,
        resolveProviderCredential,
      } = await import("@/lib/ai/config.server");
      const admin = await ctx(ids.admin);
      const secret = "sk-test-private-vault-sentinel-value";
      await replaceProviderSecret(admin, { provider: "openai", secret });
      let current = await getAiConfig(admin);
      expect(current.generation.secretConfigured).toBe(false); // default generation is Lovable, never guessed from this key
      current = await saveAiConfig(admin, {
        expectedVersion: current.version,
        patch: { generation: { provider: "openai", model: "fixture-generation-model" } },
      });
      expect(current.generation.secretConfigured).toBe(true);
      expect(JSON.stringify(current)).not.toContain(secret);
      expect(JSON.stringify(current)).not.toMatch(/secretId|credentialRef|decrypted_secret/);
      expect(current.connection.status).toBe("untested");
      process.env["OPENAI_API_KEY"] = "environment-sentinel-must-not-return";
      await removeProviderSecret(admin, "openai");
      current = await getAiConfig(admin);
      expect(current.enabled).toBe(false);
      expect(current.generation.secretConfigured).toBe(false);
      expect(current.connection.status).toBe("untested");
      await expect(resolveProviderCredential("openai", current.version)).rejects.toMatchObject({
        code: "PROVIDER_UNAVAILABLE",
      });
      delete process.env["OPENAI_API_KEY"];
    });
  },
);
