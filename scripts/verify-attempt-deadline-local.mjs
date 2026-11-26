import { readFile } from "node:fs/promises";
import { randomUUID, createHash } from "node:crypto";
import pg from "pg";
import { createClient } from "@supabase/supabase-js";
import { createClientRpc } from "@tanstack/start-client-core/client-rpc";
import { runWithStartContext } from "@tanstack/start-storage-context";

// Synthetic local-only integration: actual Auth -> HTTP -> durable timer -> DB.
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
  throw Error("Isolated loopback stack required.");
const service = createClient(env.API_URL, env.SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});
const checked = ({ data, error }) => {
  if (error) throw Error("Local deadline fixture operation failed.");
  return data;
};
const admin = "10000000-0000-4000-8000-000000000005",
  teacher = "10000000-0000-4000-8000-000000000003";
const lesson = checked(
  await service
    .from("academy_lessons")
    .select("*")
    .eq("id", "40000000-0000-4000-8000-000000000001")
    .single(),
);
const configuration = checked(await service.rpc("ai_internal_configuration", {})).document;
if (configuration.enabled) throw Error("Run the deadline integration with AI disabled.");
const sourceCode = await (
  await fetch(new URL("/src/lib/assessments.functions.ts", base), {
    signal: AbortSignal.timeout(30000),
  })
).text();
const functionId = /startAssessmentAttemptFn[^\n]+createClientRpc\("([^"]+)"\)/.exec(
  sourceCode,
)?.[1];
if (!functionId) throw Error("Start function not compiled.");
const email = `deadline-${randomUUID()}@vyron.test`;
const { user } = checked(await service.auth.admin.createUser({ email, email_confirm: true }));
if (!user) throw Error("No synthetic local account.");
checked(
  await service
    .from("user_roles")
    .upsert({ user_id: user.id, role: "aluno" }, { onConflict: "user_id,role" }),
);
checked(
  await service.rpc("academy_save_catalog", {
    p_actor: admin,
    p_entity: "enrollment",
    p_expected: 0,
    p_record: {
      id: randomUUID(),
      student_user_id: user.id,
      course_id: lesson.course_id,
      class_id: null,
      plan_id: null,
      status: "active",
      starts_at: null,
      ends_at: null,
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
const hash = createHash("sha256").update(lesson.body).digest("hex");
const source = {
  id: `lesson:${lesson.id}:${lesson.version}:body:${hash}`,
  lessonId: lesson.id,
  lessonVersion: lesson.version,
  materialId: null,
  page: null,
  text: lesson.body,
  contentHash: hash,
};
async function publish() {
  const draft = checked(
    await service.rpc("assessment_save_draft", {
      p_actor: teacher,
      p_doc: {
        id: randomUUID(),
        revision: 0,
        state: "draft",
        courseId: lesson.course_id,
        classId: null,
        lessonIds: [lesson.id],
        title: "Verificação local de prazo",
        instructions: "Atividade sintética para verificar encerramento.",
        kind: "exam",
        parentVersionId: null,
        origin: null,
        sources: [source],
        rules: {
          maxScore: 10,
          durationMinutes: 1,
          attempts: 1,
          allowConsultation: false,
          reviewAnswers: false,
          showExplanations: false,
        },
        questions: [
          {
            id: randomUUID(),
            kind: "multiple_choice",
            q: "Qual fonte está registrada?",
            options: [lesson.body, "Outra fonte"],
            points: 10,
            difficulty: "easy",
            topic: "Fontes",
            sourceIds: [source.id],
            answerKey: {
              correctAnswer: lesson.body,
              acceptedAnswers: [],
              caseSensitive: false,
              rubric: "",
              explanation: "Fonte cadastrada.",
            },
          },
        ],
      },
    }),
  );
  return checked(
    await service.rpc("assessment_publish", {
      p_actor: teacher,
      p_draft: draft.id,
      p_expected: draft.revision,
      p_audience: {
        kind: "students",
        classId: null,
        studentIds: [user.id],
        availableAt: "2020-01-01T00:00:00.000Z",
        dueAt: new Date(Date.now() + 20000).toISOString(),
        releaseRule: "scheduled",
      },
    }),
  );
}
async function waitSubmitted(id, timeoutMs) {
  const until = Date.now() + timeoutMs;
  do {
    const row = checked(
      await service
        .from("assessment_attempts")
        .select("id,status,deadline_at,finished_at,revision,answered,unanswered")
        .eq("id", id)
        .single(),
    );
    if (row.status === "submitted") {
      if (Date.parse(row.finished_at) > Date.parse(row.deadline_at))
        throw Error("Finish exceeded committed deadline.");
      return row;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  } while (Date.now() < until);
  throw Error("Deadline did not close within bounded integration window.");
}
const version = await publish();
process.env.TSS_SERVER_FN_BASE = new URL("/_serverFn/", base).href;
const invoke = createClientRpc(functionId);
let http;
const decoded = await runWithStartContext({ startOptions: {} }, () =>
  invoke({
    method: "POST",
    data: { versionId: version.id },
    headers: {
      Authorization: `Bearer ${signed.session.access_token}`,
      Origin: base.origin,
      "sec-fetch-site": "same-origin",
    },
    signal: AbortSignal.timeout(60000),
    fetch: async (url, init) => {
      const response = await fetch(url, init);
      http = response.status;
      return response;
    },
  }),
);
const result = decoded.result ?? decoded;
if (decoded.error || !result.ok || result.data?.status !== "active")
  throw Error("Authenticated HTTP start failed.");
const db = new pg.Client({ connectionString: env.DB_URL });
await db.connect();
try {
  const dispatch = (
    await db.query(
      "select run_id from private.assessment_deadline_dispatches where attempt_id=$1",
      [result.data.id],
    )
  ).rows[0];
  if (!dispatch?.run_id) throw Error("No durable deadline run registered.");
  console.log(
    JSON.stringify({
      http,
      workflowRegistered: true,
      aiEnabled: false,
      waitingWithoutBrowser: true,
    }),
  );
  const closed = await waitSubmitted(result.data.id, 70000);
  process.env.WORKFLOW_TARGET_WORLD = "local";
  const { getRun } = await import("workflow/api");
  let state;
  const until = Date.now() + 15000;
  do {
    state = await getRun(dispatch.run_id).status;
    if (state === "completed") break;
    await new Promise((resolve) => setTimeout(resolve, 500));
  } while (Date.now() < until);
  if (state !== "completed") throw Error("Deadline Workflow did not complete.");
  console.log(
    JSON.stringify({
      workflowStatus: state,
      attemptStatus: closed.status,
      finishAtDeadline: Date.parse(closed.finished_at) === Date.parse(closed.deadline_at),
      blankAnswers: closed.unanswered,
    }),
  );
  // Simulate a crash before dispatch: commit only the DB attempt, no HTTP start.
  const fallbackVersion = await publish();
  const fallback = checked(
    await service.rpc("assessment_start_attempt", {
      p_actor: user.id,
      p_version: fallbackVersion.id,
    }),
  ).attempt;
  checked(
    await service
      .from("assessment_attempts")
      .update({
        started_at: new Date(Date.now() - 60000).toISOString(),
        deadline_at: new Date(Date.now() - 1000).toISOString(),
      })
      .eq("id", fallback.id),
  );
  const fallbackDispatch = (
    await db.query(
      "select run_id from private.assessment_deadline_dispatches where attempt_id=$1",
      [fallback.id],
    )
  ).rows[0];
  if (fallbackDispatch?.run_id) throw Error("Fallback fixture unexpectedly dispatched.");
  console.log(JSON.stringify({ fallbackWaitingForSqlCron: true, workflowRegistered: false }));
  const fallbackClosed = await waitSubmitted(fallback.id, 75000);
  console.log(
    JSON.stringify({
      sqlCronClosedWithoutWorkflow: true,
      attemptStatus: fallbackClosed.status,
      finishAtDeadline:
        Date.parse(fallbackClosed.finished_at) === Date.parse(fallbackClosed.deadline_at),
    }),
  );
} finally {
  await db.end();
}
