import { readFile, mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Input comes from `supabase status --output json`, never from a hosted env pull.
const repo = fileURLToPath(new URL("../", import.meta.url));
try {
  let text = "";
  for await (const chunk of process.stdin) {
    text += chunk.toString("utf8");
    if (text.length > 65536) throw Error("Unexpected status size.");
  }
  const status = JSON.parse(text.replace(/^\uFEFF/, ""));
  const fields = ["API_URL", "DB_URL", "ANON_KEY", "SERVICE_ROLE_KEY", "JWT_SECRET"];
  if (fields.some((key) => typeof status[key] !== "string" || !status[key]))
    throw Error("Incomplete local status.");
  const database = new URL(status.DB_URL);
  if (
    status.API_URL !== "http://127.0.0.1:54321" ||
    database.hostname !== "127.0.0.1" ||
    database.port !== "54322"
  )
    throw Error("Unexpected stack.");
  const config = await readFile(resolve(repo, "supabase/config.toml"), "utf8");
  if (!config.includes('project_id = "rhenllhnssimxqgibgku"')) throw Error("Unexpected project.");
  const folder = resolve(repo, ".superpowers/sdd/2026-10-20-ai-foundation");
  await mkdir(folder, { recursive: true });
  await writeFile(
    resolve(folder, "local-env.json"),
    JSON.stringify(Object.fromEntries(fields.map((key) => [key, status[key]]))),
    { mode: 0o600 },
  );
  process.stdout.write("Ambiente local de testes preparado. Nenhuma credencial foi exibida.\n");
} catch {
  process.stderr.write(
    "Não foi possível preparar o ambiente. Use somente o status JSON da pilha local 54321/54322.\n",
  );
  process.exitCode = 1;
}
