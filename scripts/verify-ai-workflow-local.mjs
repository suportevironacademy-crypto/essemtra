import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { createClientRpc } from "@tanstack/start-client-core/client-rpc";
import { runWithStartContext } from "@tanstack/start-storage-context";

// This diagnostic intentionally cannot target a hosted database or application.
const base = new URL(process.env.VYRON_TEST_APP_URL ?? "http://127.0.0.1:5173");
const local = JSON.parse(
  (await readFile(".superpowers/sdd/2026-10-20-ai-foundation/local-env.json", "utf8")).replace(
    /^\uFEFF/,
    "",
  ),
);
if (base.hostname !== "127.0.0.1" || new URL(local.API_URL).hostname !== "127.0.0.1")
  throw new Error("Loopback endpoints required.");
const service = createClient(local.API_URL, local.SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});
const checked = ({ data, error }) => {
  if (error) throw new Error("Local database diagnostic failed.");
  return data;
};
const email = `workflow-${randomUUID()}@vyron.test`;
const { user } = checked(await service.auth.admin.createUser({ email, email_confirm: true }));
if (!user) throw new Error("No local test account created.");
const admin = user.id;
checked(await service.from("user_roles").insert({ user_id: admin, role: "admin" }));
// generateLink creates a local authentication challenge without sending email.
const challenge = checked(await service.auth.admin.generateLink({ type: "magiclink", email }));
const auth = createClient(local.API_URL, local.ANON_KEY, { auth: { persistSession: false } });
const verified = checked(
  await auth.auth.verifyOtp({ token_hash: challenge.properties.hashed_token, type: "magiclink" }),
);
if (verified.user?.id !== admin || !verified.session?.access_token)
  throw new Error("Unexpected local authentication identity.");
const jwt = verified.session.access_token;
const original = checked(await service.rpc("ai_internal_configuration", {})).document;
try {
  // An incomplete synthetic configuration fails before any external provider call.
  checked(
    await service.rpc("ai_save_configuration", {
      p_actor: admin,
      p_expected: original.version,
      p_document: {
        ...original,
        enabled: false,
        generation: { ...original.generation, model: "" },
      },
    }),
  );
  const source = await (
    await fetch(new URL("/src/lib/ai.functions.ts", base), { signal: AbortSignal.timeout(30000) })
  ).text();
  const match = /enqueueAiJobFn[^\n]+createClientRpc\("([^"]+)"\)/.exec(source);
  if (!match) throw new Error("No compiled server function found.");
  const idempotencyKey = randomUUID();
  let responseStatus;
  process.env.TSS_SERVER_FN_BASE = new URL("/_serverFn/", base).href;
  const invoke = createClientRpc(match[1]);
  const decoded = await runWithStartContext({ startOptions: {} }, () =>
    invoke({
      method: "POST",
      data: { operation: "test_connection", scope: { lessonIds: [] }, payload: {}, idempotencyKey },
      headers: {
        Authorization: `Bearer ${jwt}`,
        Origin: base.origin,
        "sec-fetch-site": "same-origin",
      },
      signal: AbortSignal.timeout(60000),
      fetch: async (url, init) => {
        const response = await fetch(url, init);
        responseStatus = response.status;
        return response;
      },
    }),
  );
  const result = decoded.result ?? decoded;
  if (decoded.error) throw new Error(`Server function error: ${decoded.error.message}`);
  if (!result.ok || !result.data?.id || !result.data?.runId)
    throw new Error(`Durable start failed: ${JSON.stringify(result)}`);
  const jobId = result.data.id;
  let job;
  const deadline = Date.now() + 45000;
  do {
    job = checked(
      await service
        .from("ai_jobs")
        .select("id,status,attempt_count,error_code,result_ref")
        .eq("id", jobId)
        .single(),
    );
    if (["succeeded", "failed", "cancelled"].includes(job.status)) break;
    await new Promise((resolve) => setTimeout(resolve, 500));
  } while (Date.now() < deadline);
  if (
    job.status !== "failed" ||
    job.error_code !== "INVALID_INPUT" ||
    job.attempt_count !== 1 ||
    job.result_ref !== null
  )
    throw new Error(`Unexpected persisted outcome: ${JSON.stringify(job)}`);
  console.log(
    JSON.stringify({
      http: responseStatus,
      durableRunCreated: true,
      persistedStatus: job.status,
      attempts: job.attempt_count,
      sanitizedError: job.error_code,
      providerRequests: 0,
    }),
  );
} finally {
  const current = checked(await service.rpc("ai_internal_configuration", {})).document;
  checked(
    await service.rpc("ai_save_configuration", {
      p_actor: admin,
      p_expected: current.version,
      p_document: { ...original, enabled: false },
    }),
  );
}
