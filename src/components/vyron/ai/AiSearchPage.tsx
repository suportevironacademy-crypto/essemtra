import { useEffect, useRef, useState } from "react";
import { AppShell } from "../AppShell";
import type { Role } from "../AppShell";
import { useAccount } from "../AuthProvider";
import { PageHead, Panel } from "../ui";
import { Button } from "@/components/ui/button";
import { searchLessonsFn, searchMaterialsFn } from "@/lib/ai.functions";
import type { SearchHit } from "@/lib/ai/retrieval-contracts";
export function AiSearchPage({ role, initialQuery = "" }: { role: Role; initialQuery?: string }) {
  const { account, loading } = useAccount();
  if (loading) return <p role="status">Carregando conta…</p>;
  if (!account) return <p role="alert">Entre na sua conta.</p>;
  if (role !== "aluno" && !account.roles.some((item) => item === role || item === "admin"))
    return <p role="alert">Acesso restrito.</p>;
  return (
    <AppShell role={role}>
      <SearchBody key={account.id} initialQuery={initialQuery} />
    </AppShell>
  );
}
function SearchBody({ initialQuery }: { initialQuery: string }) {
  const [query, setQuery] = useState(initialQuery),
    [kind, setKind] = useState("lessons"),
    [hits, setHits] = useState<SearchHit[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [searched, setSearched] = useState(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  async function search() {
    setBusy(true);
    setError("");
    setHits([]);
    try {
      const result = await (kind === "materials" ? searchMaterialsFn : searchLessonsFn)({
        data: { query: query.trim(), limit: 10 },
      });
      if (!alive.current) return;
      if (!result.ok) throw Error(result.message);
      setHits(result.data);
      setSearched(true);
    } catch (cause) {
      if (alive.current)
        setError(
          cause instanceof Error ? cause.message : "Não foi possível buscar. Tente novamente.",
        );
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  return (
    <div className="ai-support-page mx-auto max-w-5xl space-y-5 p-4 sm:p-6">
      <PageHead
        title="Busca por significado"
        sub="Encontre aulas e materiais oficiais disponíveis para sua conta."
      />
      <Panel>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void search();
          }}
          className="space-y-3"
        >
          <label className="block text-sm">
            O que você quer aprender?
            <input
              className="support-input mt-2"
              value={query}
              maxLength={2000}
              onChange={(event) => setQuery(event.target.value)}
              required
            />
          </label>
          <label className="block text-sm">
            Pesquisar em
            <select
              className="support-input mt-2"
              value={kind}
              onChange={(event) => setKind(event.target.value)}
            >
              <option value="lessons">Aulas e conteúdo oficial</option>
              <option value="materials">Arquivos e materiais extraídos</option>
            </select>
          </label>
          <Button disabled={busy || !query.trim()} type="submit">
            {busy ? "Buscando…" : "Buscar por significado"}
          </Button>
        </form>
      </Panel>
      {busy && <p role="status">Consultando o índice autorizado…</p>}
      {error && <p role="alert">{error}</p>}
      {hits.map((hit) => (
        <Panel key={`${hit.lessonId}:${hit.sourceIds.join(",")}`}>
          <a href={hit.url} className="text-lg font-semibold text-primary underline">
            {hit.title}
          </a>
          <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6">{hit.reason}</p>
          <p className="mt-3 text-xs text-muted-foreground">
            Fonte oficial da aula · {hit.sourceIds.length} referência(s)
          </p>
        </Panel>
      ))}
      {searched && !busy && !error && !hits.length && (
        <p>
          Nenhuma fonte autorizada correspondeu à busca. Tente descrever sua dúvida de outra forma.
        </p>
      )}
    </div>
  );
}
