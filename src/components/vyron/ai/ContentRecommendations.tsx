import { useEffect, useRef, useState } from "react";
import { useAccount } from "../AuthProvider";
import { Button } from "@/components/ui/button";
import { Panel } from "../ui";
import { recommendContentFn } from "@/lib/support.functions";
import type { Recommendation } from "@/lib/support/contracts";
export function ContentRecommendations({ attemptId }: { attemptId: string }) {
  const { account } = useAccount();
  return account ? (
    <RecommendationsBody key={`${account.id}:${attemptId}`} attemptId={attemptId} />
  ) : null;
}
function RecommendationsBody({ attemptId }: { attemptId: string }) {
  const [items, setItems] = useState<Recommendation[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [done, setDone] = useState(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  async function load() {
    setBusy(true);
    setError("");
    try {
      const result = await recommendContentFn({ data: { attemptId } });
      if (!alive.current) return;
      if (!result.ok) throw Error(result.message);
      setItems(result.data);
      setDone(true);
    } catch (cause) {
      if (alive.current)
        setError(cause instanceof Error ? cause.message : "Não foi possível recomendar conteúdo.");
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  return (
    <Panel title="Próximos estudos">
      <Button variant="outline" disabled={busy} onClick={() => void load()}>
        {busy ? "Consultando fontes…" : "Recomendar aulas para estudar"}
      </Button>
      {error && (
        <p className="mt-3 text-sm" role="alert">
          {error}
        </p>
      )}
      <ul className="mt-3 space-y-3">
        {items.map((item) => (
          <li key={item.lessonId}>
            <a className="font-medium text-primary underline" href={item.url}>
              {item.title}
            </a>
            <p className="mt-1 text-sm">{item.reason}</p>
          </li>
        ))}
      </ul>
      {done && !items.length && (
        <p className="mt-3 text-sm">Não há recomendação fundamentada disponível nesta consulta.</p>
      )}
    </Panel>
  );
}
