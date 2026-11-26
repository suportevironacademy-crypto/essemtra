import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { getTeacherAssessmentAttemptsFn } from "@/lib/assessments.functions";
import type { TeacherAttemptsPage } from "@/lib/assessments/contracts";
import { useAccount } from "../AuthProvider";
import { FormError } from "../academy/forms";
import { Table } from "../ui";
export function TeacherAttemptList({
  versionId,
  cycle = 0,
  onOpen,
}: {
  versionId: string;
  cycle?: number;
  onOpen: (attemptId: string) => void;
}) {
  const { account } = useAccount();
  const [cursor, setCursor] = useState<string | undefined>(),
    [history, setHistory] = useState<(string | undefined)[]>([]),
    [data, setData] = useState<{ key: string; page: TeacherAttemptsPage } | null>(null),
    [error, setError] = useState<string | null>(null),
    [loading, setLoading] = useState(false);
  const key = `${account?.id}:${versionId}:${cursor}`;
  useEffect(() => {
    setCursor(undefined);
    setHistory([]);
  }, [versionId, account?.id]);
  useEffect(() => {
    let active = true;
    setData(null);
    setLoading(true);
    setError(null);
    void getTeacherAssessmentAttemptsFn({
      data: { versionId, limit: 20, ...(cursor ? { cursor } : {}) },
    })
      .then((result) => {
        if (!active) return;
        if (result.ok) setData({ key, page: result.data });
        else setError(result.message);
      })
      .catch(() => {
        if (active) setError("Não foi possível carregar as tentativas.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [key, versionId, cursor, cycle]);
  const page = data?.key === key ? data.page : null;
  return (
    <div className="space-y-3">
      <FormError error={error} />
      {loading && <p role="status">Carregando tentativas…</p>}
      {page?.attempts.length ? (
        <Table
          head={["Aluno", "Tentativa", "Entrega", "Resultado", "Correção"]}
          rows={page.attempts.map((row) => [
            row.studentName,
            String(row.seq),
            row.status === "submitted"
              ? `${row.answered} respondidas · ${row.unanswered} em branco`
              : "Em andamento",
            row.released && row.releasedScore !== null
              ? `Nota liberada: ${row.releasedScore.toFixed(1)}`
              : "Aguardando liberação",
            <Button
              key="open"
              type="button"
              variant="outline"
              disabled={row.status !== "submitted"}
              onClick={() => onOpen(row.id)}
            >
              Revisar tentativa de {row.studentName}
            </Button>,
          ])}
        />
      ) : (
        !loading &&
        !error && <p className="text-sm text-muted-foreground">Nenhuma tentativa nesta página.</p>
      )}
      <div className="flex flex-wrap gap-2">
        {history.length > 0 && (
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setCursor(history.at(-1));
              setHistory((old) => old.slice(0, -1));
            }}
          >
            Tentativas anteriores
          </Button>
        )}
        {page?.nextCursor && (
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setHistory((old) => [...old, cursor]);
              setCursor(page.nextCursor!);
            }}
          >
            Próximas tentativas
          </Button>
        )}
      </div>
    </div>
  );
}
