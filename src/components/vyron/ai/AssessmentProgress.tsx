import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { listStudentAssessmentsFn } from "@/lib/assessments.functions";
import type { StudentAssessmentLibrary } from "@/lib/assessments/contracts";
import { useAccount } from "../AuthProvider";
import { FormError } from "../academy/forms";
import { Panel } from "../ui";
import { Button } from "@/components/ui/button";
export function AssessmentProgress() {
  const { account } = useAccount(),
    [loaded, setLoaded] = useState<{
      actorId: string;
      value: StudentAssessmentLibrary["progress"];
    } | null>(null),
    [error, setError] = useState<string | null>(null),
    [cycle, setCycle] = useState(0);
  const data = loaded?.actorId === account?.id ? loaded?.value : null;
  useEffect(() => {
    let active = true;
    setError(null);
    if (!account) return;
    const actorId = account.id;
    void listStudentAssessmentsFn({ data: { limit: 1 } })
      .then((result) => {
        if (!active) return;
        if (result.ok) setLoaded({ actorId, value: result.data.progress });
        else setError(result.message);
      })
      .catch(() => {
        if (active) setError("Não foi possível carregar as notas liberadas.");
      });
    return () => {
      active = false;
    };
  }, [account?.id, cycle]);
  return (
    <Panel title="Desempenho nas avaliações">
      <FormError error={error} />
      {data ? (
        <>
          <p>
            {data.releasedCount}{" "}
            {data.releasedCount === 1
              ? "atividade com resultado liberado"
              : "atividades com resultado liberado"}
          </p>
          <p className="mt-2 text-sm">
            {data.averageNormalized === null
              ? "Ainda não há notas liberadas."
              : `Média das últimas notas liberadas de cada atividade: ${data.averageNormalized.toLocaleString("pt-BR", { maximumFractionDigits: 2 })} / 10`}
          </p>
        </>
      ) : (
        !error && <p role="status">Carregando resultados…</p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => setCycle((value) => value + 1)}>
          Atualizar desempenho
        </Button>
        <Button asChild variant="outline">
          <Link to="/avaliacoes">Ver avaliações e exercícios</Link>
        </Button>
      </div>
    </Panel>
  );
}
