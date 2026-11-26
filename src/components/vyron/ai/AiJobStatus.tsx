import { useEffect, useRef } from "react";
import { useAiJob } from "@/hooks/useAiJob";
import { Button } from "@/components/ui/button";
import { Bar, Panel } from "../ui";
import type { AiJob } from "@/lib/ai/contracts";

const names = {
  queued: "Na fila",
  running: "Em execução",
  retrying: "Aguardando nova tentativa",
  succeeded: "Concluída",
  failed: "Falhou",
  cancelled: "Cancelada",
};
export function AiJobStatus({
  jobId,
  onFinished,
}: {
  jobId: string | null;
  onFinished?: (job: AiJob) => void;
}) {
  const { job, error, update, retry } = useAiJob(jobId);
  const notified = useRef("");
  useEffect(() => {
    if (!job || !["succeeded", "failed", "cancelled"].includes(job.status)) return;
    const key = `${job.id}:${job.attemptCount}:${job.status}`;
    if (notified.current !== key) {
      notified.current = key;
      onFinished?.(job);
    }
  }, [job, onFinished]);
  if (!jobId) return null;
  return (
    <Panel title="Acompanhamento da tarefa">
      <div aria-live="polite" className="space-y-3 text-sm">
        <p>{job ? names[job.status] : "Consultando tarefa…"}</p>
        {job && (
          <>
            <Bar v={job.progress} />
            <p>Tentativas: {job.attemptCount} de 3</p>
            {job.errorCode && (
              <p>
                Motivo: {job.errorCode}.{" "}
                {job.errorCode === "WORKER_UNAVAILABLE"
                  ? "Retome a tarefa para confirmar o início do processamento."
                  : "Revise a configuração e as permissões antes de tentar novamente."}
              </p>
            )}
          </>
        )}
        {error && <p role="alert">{error}</p>}
        {job?.status === "failed" &&
          (job.attemptCount >= 3 ||
            !["WORKER_UNAVAILABLE", "PROVIDER_UNAVAILABLE"].includes(job.errorCode ?? "")) && (
            <p>
              Esta solicitação foi encerrada. Corrija o motivo e faça uma nova solicitação, sujeita
              às cotas atuais.
            </p>
          )}
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={() => void update()}>
            Atualizar tarefa
          </Button>
          {job &&
            job.attemptCount < 3 &&
            (["queued", "running", "retrying"].includes(job.status) ||
              (job.status === "failed" &&
                ["WORKER_UNAVAILABLE", "PROVIDER_UNAVAILABLE"].includes(job.errorCode ?? ""))) && (
              <Button type="button" onClick={() => void retry()}>
                Retomar tarefa
              </Button>
            )}
        </div>
      </div>
    </Panel>
  );
}
