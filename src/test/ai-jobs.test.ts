import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  configureLocalServerEnvironment,
  fixtureIds as ids,
  localFixtureClient,
} from "./fixtures/ai-foundation";
import { actorFromContext } from "@/lib/ai/policy.server";
import type { AiPolicyContext } from "@/lib/ai/contracts";

const { dispatch, workflowState } = vi.hoisted(() => ({
  dispatch: vi.fn(async (_id: string) => `run-${randomUUID()}`),
  workflowState: vi.fn(async () => "running"),
}));
vi.mock("@/lib/ai/dispatch.server", () => ({
  dispatchAiWorkflow: dispatch,
  aiWorkflowState: workflowState,
}));

describe.skipIf(!process.env["VYRON_TEST_DATABASE_URL"])("durable authorized AI jobs", () => {
  let teacher: AiPolicyContext, other: AiPolicyContext, admin: AiPolicyContext;
  beforeAll(async () => {
    await configureLocalServerEnvironment();
    const context = async (id: string): Promise<AiPolicyContext> => {
      const supabase = await localFixtureClient(id);
      return {
        actor: await actorFromContext({ userId: id, supabase }),
        supabase,
        execution: { mode: "session" },
      };
    };
    [teacher, other, admin] = await Promise.all([
      context(ids.teacher),
      context(ids.studentB),
      context(ids.admin),
    ]);
    const { getAiConfig, saveAiConfig } = await import("@/lib/ai/config.server");
    const config = await getAiConfig(admin);
    await saveAiConfig(admin, { expectedVersion: config.version, patch: { enabled: false } });
  });
  const request = () => ({
    operation: "extract_material" as const,
    scope: { courseId: ids.courseA, lessonIds: [ids.lessonA] },
    payload: { materialId: randomUUID(), revision: 1 },
    idempotencyKey: randomUUID(),
  });
  it("explicitly rejects an operation with no registered handler", async () => {
    const { enqueueAiJob } = await import("@/lib/ai/jobs.server");
    await expect(
      enqueueAiJob(teacher, { ...request(), operation: "read_progress" }),
    ).rejects.toMatchObject({ code: "WORKER_UNAVAILABLE" });
  });
  it("recovers an unconfirmed start, returns the same persisted job and isolates accounts", async () => {
    const { enqueueAiJob, getAiJob, registerAiHandler } = await import("@/lib/ai/jobs.server");
    registerAiHandler("extract_material", async () => ({ resultRef: "fixture-material" }));
    dispatch.mockRejectedValueOnce(new Error("private-provider-secret"));
    const input = request(),
      first = await enqueueAiJob(teacher, input);
    expect(first.status).toBe("queued");
    expect(first.errorCode).toBe("WORKER_UNAVAILABLE");
    expect(JSON.stringify(first)).not.toContain("private-provider-secret");
    const recovered = await enqueueAiJob(teacher, input);
    expect(recovered.id).toBe(first.id);
    expect(recovered.runId).toMatch(/^run-/);
    expect((await getAiJob(teacher, first.id)).id).toBe(first.id);
    await expect(getAiJob(other, first.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      enqueueAiJob(teacher, { ...input, payload: { materialId: randomUUID(), revision: 1 } }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });
  it("executes once under a concurrent replay even while global AI is off", async () => {
    const { enqueueAiJob, runAiJob, getAiJob, registerAiHandler } =
      await import("@/lib/ai/jobs.server");
    let calls = 0;
    registerAiHandler("extract_material", async () => {
      calls++;
      await new Promise((resolve) => setTimeout(resolve, 60));
      return { resultRef: "fixture-completed" };
    });
    const job = await enqueueAiJob(teacher, request());
    await Promise.allSettled(Array.from({ length: 5 }, () => runAiJob(job.id)));
    expect(calls).toBe(1);
    const result = await getAiJob(teacher, job.id);
    expect(result).toMatchObject({
      status: "succeeded",
      attemptCount: 1,
      resultRef: "fixture-completed",
    });
    expect(await runAiJob(job.id)).toEqual({ resultRef: "fixture-completed" });
    expect(calls).toBe(1);
  });
  it("keeps execution and dispatch tokens private even for the job owner", async () => {
    const { enqueueAiJob } = await import("@/lib/ai/jobs.server");
    const job = await enqueueAiJob(teacher, request()),
      service = await localFixtureClient(ids.admin, "service_role");
    expect((await service.rpc("ai_claim_job", { p_id: job.id })).error).toBeNull();
    const raw = await teacher.supabase
      .from("ai_jobs")
      .select("execution_token,dispatch_token")
      .eq("id", job.id);
    expect(raw.error?.code).toBe("42501");
    const safe = await teacher.supabase
      .from("ai_jobs")
      .select("id,status,progress")
      .eq("id", job.id);
    expect(safe.error).toBeNull();
    expect(safe.data?.[0]?.id).toBe(job.id);
  });
  it("rechecks a revoked teacher before payload execution and before result confirmation", async () => {
    const { enqueueAiJob, runAiJob, registerAiHandler } = await import("@/lib/ai/jobs.server");
    const service = await localFixtureClient(ids.admin, "service_role");
    let calls = 0;
    const setActive = async (active: boolean) => {
      const result = await service
        .from("academy_teaching_assignments")
        .update({ active })
        .eq("teacher_user_id", ids.teacher)
        .eq("course_id", ids.courseA);
      expect(result.error).toBeNull();
    };
    registerAiHandler("extract_material", async () => {
      calls++;
      return { resultRef: "forbidden-result" };
    });
    const before = await enqueueAiJob(teacher, request());
    try {
      await setActive(false);
      await expect(runAiJob(before.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
      expect(calls).toBe(0);
      expect(
        (await service.from("ai_jobs").select("status").eq("id", before.id).single()).data?.status,
      ).toBe("cancelled");
    } finally {
      await setActive(true);
    }
    registerAiHandler("extract_material", async () => {
      await setActive(false);
      return { resultRef: "forbidden-result" };
    });
    const during = await enqueueAiJob(teacher, request());
    try {
      await expect(runAiJob(during.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
      const stored = await service
        .from("ai_jobs")
        .select("status,result_ref")
        .eq("id", during.id)
        .single();
      expect(stored.data?.result_ref).toBeNull();
      expect(stored.data?.status).not.toBe("succeeded");
    } finally {
      await setActive(true);
    }
  });
  it("limits transient failures to three total executions", async () => {
    const { enqueueAiJob, runAiJob, getAiJob, registerAiHandler, retryAiJob } =
      await import("@/lib/ai/jobs.server");
    const { AiError } = await import("@/lib/ai/errors");
    let calls = 0;
    registerAiHandler("extract_material", async () => {
      calls++;
      throw new AiError("PROVIDER_UNAVAILABLE", "private-provider-secret");
    });
    const job = await enqueueAiJob(teacher, request());
    for (let i = 0; i < 3; i++)
      await expect(runAiJob(job.id)).rejects.toMatchObject({ code: "PROVIDER_UNAVAILABLE" });
    expect(await getAiJob(teacher, job.id)).toMatchObject({
      status: "failed",
      attemptCount: 3,
      resultRef: null,
    });
    await expect(runAiJob(job.id)).rejects.toMatchObject({ code: "PROVIDER_UNAVAILABLE" });
    await expect(retryAiJob(teacher, job.id)).rejects.toMatchObject({ code: "CONFLICT" });
    expect(calls).toBe(3);
  });
  it("recovers a confirmed workflow that ended before claiming the persisted job", async () => {
    const { enqueueAiJob, retryAiJob } = await import("@/lib/ai/jobs.server");
    const first = await enqueueAiJob(teacher, request());
    expect(first.runId).toBeTruthy();
    workflowState.mockResolvedValueOnce("failed");
    const recovered = await retryAiJob(teacher, first.id);
    expect(recovered.id).toBe(first.id);
    expect(recovered.runId).toBeTruthy();
    expect(recovered.runId).not.toBe(first.runId);
    expect(recovered.attemptCount).toBe(0);
  });
});
