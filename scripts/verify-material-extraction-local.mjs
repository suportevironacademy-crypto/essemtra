import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { createClientRpc } from "@tanstack/start-client-core/client-rpc";
import { runWithStartContext } from "@tanstack/start-storage-context";
import { pdfFixture } from "../src/test/fixtures/ai-support.ts";

const base = new URL(process.env.VYRON_TEST_APP_URL ?? "http://127.0.0.1:5173");
const env = JSON.parse(
  (await readFile(".superpowers/sdd/2026-10-20-ai-foundation/local-env.json", "utf8")).replace(
    /^\uFEFF/,
    "",
  ),
);
if (
  base.hostname !== "127.0.0.1" ||
  new URL(env.API_URL).hostname !== "127.0.0.1" ||
  new URL(env.DB_URL).hostname !== "127.0.0.1" ||
  new URL(env.DB_URL).port !== "54322"
)
  throw Error("Isolated local stack required.");
const service = createClient(env.API_URL, env.SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});
const checked = ({ data, error }) => {
  if (error) throw Error("Local extraction fixture operation failed.");
  return data;
};
const configuration = checked(await service.rpc("ai_internal_configuration", {})).document;
if (configuration.enabled) throw Error("Run with AI disabled.");
const email = `material-${randomUUID()}@vyron.test`,
  { user } = checked(await service.auth.admin.createUser({ email, email_confirm: true }));
if (!user) throw Error("No local identity.");
checked(
  await service.from("user_roles").upsert(
    [
      { user_id: user.id, role: "professor" },
      { user_id: user.id, role: "aluno" },
    ],
    { onConflict: "user_id,role" },
  ),
);
const lessonId = "40000000-0000-4000-8000-000000000001",
  courseId = "20000000-0000-4000-8000-000000000001";
checked(
  await service.rpc("academy_save_catalog", {
    p_actor: "10000000-0000-4000-8000-000000000005",
    p_entity: "assignment",
    p_expected: 0,
    p_record: {
      id: randomUUID(),
      teacher_user_id: user.id,
      course_id: courseId,
      class_id: null,
      active: true,
      revision: 1,
    },
  }),
);
const challenge = checked(await service.auth.admin.generateLink({ type: "magiclink", email }));
const auth = createClient(env.API_URL, env.ANON_KEY, { auth: { persistSession: false } });
const signed = checked(
  await auth.auth.verifyOtp({ token_hash: challenge.properties.hashed_token, type: "magiclink" }),
);
if (signed.user?.id !== user.id || !signed.session?.access_token)
  throw Error("Unexpected local identity.");
const source = await (
  await fetch(new URL("/src/lib/ai.functions.ts", base), { signal: AbortSignal.timeout(30000) })
).text();
process.env.TSS_SERVER_FN_BASE = new URL("/_serverFn/", base).href;
const http = [];
async function invoke(name, data) {
  const id = new RegExp(name + '[^\\n]+createClientRpc\\("([^"]+)"\\)').exec(source)?.[1];
  if (!id) throw Error("Server function not compiled: " + name);
  const decoded = await runWithStartContext({ startOptions: {} }, () =>
    createClientRpc(id)({
      method: "POST",
      data,
      headers: {
        Authorization: `Bearer ${signed.session.access_token}`,
        Origin: base.origin,
        "sec-fetch-site": "same-origin",
      },
      signal: AbortSignal.timeout(60000),
      fetch: async (url, init) => {
        const response = await fetch(url, init);
        http.push(response.status);
        return response;
      },
    }),
  );
  const result = decoded.result ?? decoded;
  if (decoded.error || !result.ok) throw Error("Authenticated extraction HTTP failed.");
  return result.data;
}
const bytes = pdfFixture(["Official HTTP upload page one", "Official HTTP upload page two"]);
const prepared = await invoke("createMaterialUploadFn", {
  lessonId,
  mimeType: "application/pdf",
  sizeBytes: bytes.length,
});
checked(
  await auth.storage
    .from("academy-materials")
    .uploadToSignedUrl(prepared.path, prepared.token, bytes, { contentType: "application/pdf" }),
);
const job = await invoke("requestMaterialExtractionFn", { materialId: prepared.material.id });
if (!job.runId) throw Error("No durable extraction workflow registered.");
let stored;
const until = Date.now() + 60000;
do {
  stored = checked(
    await service.from("ai_jobs").select("status,error_code,result_ref").eq("id", job.id).single(),
  );
  if (["succeeded", "failed", "cancelled"].includes(stored.status)) break;
  await new Promise((resolve) => setTimeout(resolve, 500));
} while (Date.now() < until);
if (stored.status !== "succeeded")
  throw Error("Actual extraction workflow failed: " + stored.error_code);
const material = checked(
  await service
    .from("academy_materials")
    .select("extraction_status,content_hash")
    .eq("id", prepared.material.id)
    .single(),
);
const pages = checked(
  await service
    .from("ai_material_sources")
    .select("page,text")
    .eq("material_id", prepared.material.id)
    .order("page"),
);
if (
  material.extraction_status !== "ready" ||
  pages.length !== 2 ||
  pages[1].text !== "Official HTTP upload page two"
)
  throw Error("Invalid persisted sources.");
const download = await invoke("getMaterialDownloadFn", { materialId: prepared.material.id });
const downloaded = await fetch(download.url);
if (downloaded.status !== 200 || (await downloaded.arrayBuffer()).byteLength !== bytes.length)
  throw Error("Private download failed.");
process.env.WORKFLOW_TARGET_WORLD = "local";
const { getRun } = await import("workflow/api");
const workflowStatus = await getRun(job.runId).status;
if (workflowStatus !== "completed") throw Error("Workflow completion not yet confirmed.");
console.log(
  JSON.stringify({
    http,
    workflowStatus,
    materialStatus: material.extraction_status,
    persistedPages: pages.length,
    hashPersisted: /^[a-f0-9]{64}$/.test(material.content_hash),
    privateDownload: true,
    aiEnabled: false,
  }),
);
