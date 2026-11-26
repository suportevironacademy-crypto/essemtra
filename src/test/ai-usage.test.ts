import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import {
  configureLocalServerEnvironment,
  fixtureIds as ids,
  localFixtureClient,
} from "./fixtures/ai-foundation";
import { actorFromContext } from "@/lib/ai/policy.server";
import type { AiPolicyContext } from "@/lib/ai/contracts";

describe("AI usage accounting values", () => {
  it("uses the Sao Paulo date at the exact day boundary", async () => {
    const { usageDay } = await import("@/lib/ai/usage.server");
    expect(usageDay("2026-10-21T02:59:59Z")).toBe("2026-10-20");
    expect(usageDay("2026-10-21T03:00:00Z")).toBe("2026-10-21");
  });
  it("keeps unknown usage null and computes conservative integer micros", async () => {
    const { actualUsageFromResult, pricePerMillionMicros, estimateCostMicros } =
      await import("@/lib/ai/usage.server");
    expect(actualUsageFromResult({ usage: {} })).toMatchObject({
      inputTokens: null,
      outputTokens: null,
      costMicros: null,
    });
    expect(
      actualUsageFromResult({
        usage: { inputTokens: 0 },
        providerMetadata: {
          gateway: { asyncJob: { webhookSigningSecret: "private-signing-secret" } },
        },
      }),
    ).toEqual({ inputTokens: 0, outputTokens: null, costMicros: null });
    expect(pricePerMillionMicros("0.0000025")).toBe(2500000);
    expect(
      estimateCostMicros(100, 20, {
        inputMicrosPerMillion: 2500000,
        outputMicrosPerMillion: 10000000,
      }),
    ).toBe(450);
    expect(estimateCostMicros(1, 0, { inputMicrosPerMillion: 1, outputMicrosPerMillion: 0 })).toBe(
      1,
    );
  });
});

describe.skipIf(!process.env["VYRON_TEST_DATABASE_URL"])("atomic AI reservations", () => {
  let admin: AiPolicyContext;
  beforeAll(async () => {
    await configureLocalServerEnvironment();
    const supabase = await localFixtureClient(ids.admin);
    admin = {
      actor: await actorFromContext({ userId: ids.admin, supabase }),
      supabase,
      execution: { mode: "session" },
    };
  });
  it("allows exactly one of ten concurrent requests when one daily slot remains", async () => {
    const { reserveUsage, releaseUnusedReservation, usageDay } =
      await import("@/lib/ai/usage.server");
    const { getAiConfig, saveAiConfig } = await import("@/lib/ai/config.server");
    const service = await localFixtureClient(ids.admin, "service_role");
    const existing = await service
      .from("ai_usage_reservations")
      .select("actor_id,status,created_at");
    expect(existing.error).toBeNull();
    const today = usageDay(new Date().toISOString());
    const rows = (existing.data ?? []).filter(
      (row) => row.status !== "released" && usageDay(row.created_at) === today,
    );
    const current = await getAiConfig(admin);
    const config = await saveAiConfig(admin, {
      expectedVersion: current.version,
      patch: {
        enabled: false,
        generation: { provider: "openai", model: "fixture-quota-model" },
        limits: {
          ...current.limits,
          globalDailyRequests: rows.length + 1,
          userDailyRequests: rows.filter((row) => row.actor_id === ids.admin).length + 1,
          requestsPerMinute: 1000,
          maxConcurrent: 20,
          maxInputTokens: 5000,
          maxOutputTokens: 500,
          dailyBudgetMicros: null,
        },
      },
    });
    const requests = Array.from({ length: 10 }, () =>
      reserveUsage(admin, {
        requestId: randomUUID(),
        operation: "test_connection",
        scope: { lessonIds: [] },
        provider: "openai",
        model: config.generation.model,
        configVersion: config.version,
        estimatedInputTokens: 100,
        maxOutputTokens: 20,
      }),
    );
    const outcomes = await Promise.allSettled(requests);
    const accepted = outcomes.filter((result) => result.status === "fulfilled");
    expect(accepted).toHaveLength(1);
    expect(
      outcomes.filter(
        (result) => result.status === "rejected" && result.reason.code === "LIMIT_REACHED",
      ),
    ).toHaveLength(9);
    for (const result of accepted)
      if (result.status === "fulfilled") await releaseUnusedReservation(result.value.id);
  });
  it("blocks an unpriced model before a provider call when a monetary cap is active", async () => {
    const { meterProviderCall } = await import("@/lib/ai/usage.server");
    const { getAiConfig, saveAiConfig } = await import("@/lib/ai/config.server");
    const current = await getAiConfig(admin);
    const config = await saveAiConfig(admin, {
      expectedVersion: current.version,
      patch: {
        enabled: false,
        generation: { provider: "openai", model: `fixture-unpriced-${randomUUID()}` },
        limits: {
          ...current.limits,
          globalDailyRequests: 100000,
          userDailyRequests: 100000,
          dailyBudgetMicros: 1000000,
        },
      },
    });
    let calls = 0;
    await expect(
      meterProviderCall(
        admin,
        {
          requestId: randomUUID(),
          operation: "test_connection",
          scope: { lessonIds: [] },
          provider: "openai",
          model: config.generation.model,
          configVersion: config.version,
          estimatedInputTokens: 100,
          maxOutputTokens: 20,
        },
        async () => {
          calls++;
          return {
            value: "unexpected",
            usage: { inputTokens: null, outputTokens: null, costMicros: null },
          };
        },
      ),
    ).rejects.toMatchObject({ code: "LIMIT_REACHED" });
    expect(calls).toBe(0);
    await saveAiConfig(admin, {
      expectedVersion: config.version,
      patch: { limits: { ...config.limits, dailyBudgetMicros: null } },
    });
  });
  it("claims a call once, keeps unknown tokens null and retains its conservative budget", async () => {
    const {
      reserveUsage,
      meterProviderCall,
      releaseUnusedReservation,
      getAiMetrics,
      setAiModelPrice,
    } = await import("@/lib/ai/usage.server");
    const { getAiConfig, saveAiConfig } = await import("@/lib/ai/config.server");
    const current = await getAiConfig(admin),
      model = `fixture-meter-${randomUUID()}`;
    const config = await saveAiConfig(admin, {
      expectedVersion: current.version,
      patch: {
        generation: { provider: "openai", model },
        limits: {
          ...current.limits,
          dailyBudgetMicros: null,
          currency: "USD",
          globalDailyRequests: 100000,
          userDailyRequests: 100000,
        },
      },
    });
    await setAiModelPrice(admin, {
      provider: "openai",
      model,
      currency: "USD",
      inputMicrosPerMillion: 2500000,
      outputMicrosPerMillion: 10000000,
      source: "manual",
    });
    const request = {
      requestId: randomUUID(),
      operation: "test_connection" as const,
      scope: { lessonIds: [] },
      provider: "openai" as const,
      model,
      configVersion: config.version,
      estimatedInputTokens: 100,
      maxOutputTokens: 20,
    };
    const first = await reserveUsage(admin, request),
      duplicate = await reserveUsage(admin, request);
    expect(duplicate.id).toBe(first.id);
    expect(first.reservedCostMicros).toBe(450);
    let calls = 0;
    const call = async () => {
      calls++;
      return {
        value: "response",
        usage: { inputTokens: null, outputTokens: null, costMicros: null },
      };
    };
    expect(await meterProviderCall(admin, request, call)).toBe("response");
    await expect(meterProviderCall(admin, request, call)).rejects.toMatchObject({
      code: "CONFLICT",
    });
    expect(calls).toBe(1);
    await expect(releaseUnusedReservation(first.id)).rejects.toMatchObject({ code: "CONFLICT" });
    const metrics = await getAiMetrics(admin, {
      from: new Date(Date.now() - 60000).toISOString(),
      to: new Date(Date.now() + 60000).toISOString(),
      requestId: request.requestId,
    });
    expect(metrics.requestCount).toBe(1);
    expect(metrics.events).toHaveLength(1);
    expect(metrics.events[0]).toMatchObject({
      inputTokens: null,
      outputTokens: null,
      costMicros: null,
      estimatedCostMicros: null,
    });
    const service = await localFixtureClient(ids.admin, "service_role");
    const held = await service
      .from("ai_usage_reservations")
      .select("reserved_cost_micros,budget_charge_micros")
      .eq("id", first.id)
      .single();
    expect(held.data?.reserved_cost_micros).toBe(450);
    expect(held.data?.budget_charge_micros).toBe(450);
  });
  it("settles reported tokens idempotently and rejects a changed final usage", async () => {
    const { reserveUsage, settleUsage, getAiMetrics, setAiModelPrice } =
      await import("@/lib/ai/usage.server");
    const { getAiConfig, saveAiConfig } = await import("@/lib/ai/config.server");
    const current = await getAiConfig(admin),
      model = `fixture-settle-${randomUUID()}`;
    const config = await saveAiConfig(admin, {
      expectedVersion: current.version,
      patch: { generation: { provider: "openai", model } },
    });
    await setAiModelPrice(admin, {
      provider: "openai",
      model,
      currency: "USD",
      inputMicrosPerMillion: 2500000,
      outputMicrosPerMillion: 10000000,
      source: "manual",
    });
    const requestId = randomUUID();
    const reservation = await reserveUsage(admin, {
      requestId,
      operation: "test_connection",
      scope: { lessonIds: [] },
      provider: "openai",
      model,
      configVersion: config.version,
      estimatedInputTokens: 100,
      maxOutputTokens: 20,
    });
    const service = await localFixtureClient(ids.admin, "service_role");
    expect(
      (await service.rpc("ai_start_usage", { p_id: reservation.id, p_actor: ids.admin })).data,
    ).toBe(true);
    const actual = {
      inputTokens: 12,
      outputTokens: 3,
      costMicros: null,
      durationMs: 20,
      status: "succeeded" as const,
      errorCode: null,
    };
    await settleUsage(reservation.id, actual);
    await settleUsage(reservation.id, actual);
    await expect(settleUsage(reservation.id, { ...actual, inputTokens: 99 })).rejects.toMatchObject(
      { code: "CONFLICT" },
    );
    const metrics = await getAiMetrics(admin, {
      from: new Date(Date.now() - 60000).toISOString(),
      to: new Date(Date.now() + 60000).toISOString(),
      requestId,
    });
    expect(metrics.events).toHaveLength(1);
    expect(metrics.inputTokens).toBe(12);
    expect(metrics.outputTokens).toBe(3);
    expect(metrics.estimatedCostMicros).toBe(60);
    expect(metrics.costMicros).toBeNull();
  });
});
