import pg from "pg";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

export function requireLocalDatabaseUrl(value = process.env.VYRON_TEST_DATABASE_URL) {
  if (!value) throw new Error("Defina VYRON_TEST_DATABASE_URL para o banco local de testes.");
  const parsed = new URL(value);
  if (
    !["postgres:", "postgresql:"].includes(parsed.protocol) ||
    !["127.0.0.1", "localhost", "[::1]"].includes(parsed.hostname)
  ) {
    throw new Error("Testes de banco aceitam somente conexão PostgreSQL em loopback.");
  }
  return value;
}

export async function withLocalDatabase(action) {
  const client = new pg.Client({ connectionString: requireLocalDatabaseUrl() });
  try {
    await client.connect();
    return await action(client);
  } finally {
    await client.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const filename = process.argv[2];
    if (!filename) throw new Error("Informe o arquivo SQL local.");
    const sql = await readFile(filename, "utf8");
    await withLocalDatabase((client) => client.query(sql.replace(/^\uFEFF/, "")));
    process.stdout.write("SQL local executado.\n");
  } catch {
    // Do not serialize pg errors: these may embed a connection or fixture data.
    process.stderr.write("Falha no SQL local. Confira o alvo loopback e o arquivo informado.\n");
    process.exitCode = 1;
  }
}
