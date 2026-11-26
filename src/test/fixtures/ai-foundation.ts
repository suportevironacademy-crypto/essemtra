import { readFile } from "node:fs/promises";
import { createHmac } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

export const fixtureIds = {
  studentA: "10000000-0000-4000-8000-000000000001",
  studentB: "10000000-0000-4000-8000-000000000002",
  teacher: "10000000-0000-4000-8000-000000000003",
  unassignedTeacher: "10000000-0000-4000-8000-000000000004",
  admin: "10000000-0000-4000-8000-000000000005",
  courseA: "20000000-0000-4000-8000-000000000001",
  courseB: "20000000-0000-4000-8000-000000000002",
  moduleA: "30000000-0000-4000-8000-000000000001",
  moduleB: "30000000-0000-4000-8000-000000000002",
  lessonA: "40000000-0000-4000-8000-000000000001",
  lessonB: "40000000-0000-4000-8000-000000000002",
};

export async function localFixtureClient(
  userId: string,
  role: "authenticated" | "service_role" = "authenticated",
) {
  const local = JSON.parse(
    (await readFile(".superpowers/sdd/2026-10-20-ai-foundation/local-env.json", "utf8")).replace(
      /^\uFEFF/,
      "",
    ),
  ) as Record<string, string>;
  const apiUrl = local["API_URL"]!;
  if (!["127.0.0.1", "localhost", "[::1]"].includes(new URL(apiUrl).hostname))
    throw new Error("Fixtures require the isolated loopback stack.");
  const head = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const body = Buffer.from(
    JSON.stringify({
      sub: userId,
      role,
      aud: "authenticated",
      exp: Math.floor(Date.now() / 1000) + 3600,
    }),
  ).toString("base64url");
  const token = `${head}.${body}.${createHmac("sha256", local["JWT_SECRET"]!).update(`${head}.${body}`).digest("base64url")}`;
  return createClient<Database>(apiUrl, local["ANON_KEY"]!, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
export async function configureLocalServerEnvironment() {
  const local = JSON.parse(
    (await readFile(".superpowers/sdd/2026-10-20-ai-foundation/local-env.json", "utf8")).replace(
      /^\uFEFF/,
      "",
    ),
  ) as Record<string, string>;
  if (new URL(local["API_URL"]!).hostname !== "127.0.0.1")
    throw new Error("Server fixtures require loopback.");
  process.env["SUPABASE_URL"] = local["API_URL"];
  process.env["SUPABASE_SERVICE_ROLE_KEY"] = local["SERVICE_ROLE_KEY"];
}
