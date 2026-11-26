import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  getTeacherGradingContextFn,
  releaseAssessmentGradeFn,
  requestAttemptAnalysisFn,
} from "@/lib/assessments.functions";
import { gradeReleaseSchema } from "@/lib/assessments/contracts";
import type { GradingContext } from "@/lib/assessments/grading.server";
import type { AiJob } from "@/lib/ai/contracts";
import { useAccount } from "../AuthProvider";
import { Field, fieldClass, FormError } from "../academy/forms";
import { Panel } from "../ui";
import { AiJobStatus } from "./AiJobStatus";

export function GradeReviewPanel({
  attemptId,
  onReleased,
  onJob,
}: {
  attemptId: string;
  onReleased?: () => void;
  onJob?: (job: AiJob) => void;
}) {
  const { account } = useAccount(),
    accountId = account?.id;
  const actor = useRef(accountId);
  actor.current = accountId;
  const [loaded, setLoaded] = useState<{ key: string; context: GradingContext } | null>(null),
    [cycle, setCycle] = useState(0),
    [error, setError] = useState<string | null>(null);
  const [awards, setAwards] = useState<Record<string, string>>({}),
    [feedback, setFeedback] = useState(""),
    [justification, setJustification] = useState(""),
    [proposalId, setProposalId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false),
    [confirm, setConfirm] = useState(false),
    [analyzing, setAnalyzing] = useState(false),
    [jobId, setJobId] = useState<string | null>(null);
  const dirty = useRef(false),
    analysisKey = useRef<string | null>(null),
    key = `${accountId}:${attemptId}`;
  const refresh = useCallback(() => setCycle((value) => value + 1), []);
  useEffect(() => {
    actor.current = accountId;
    return () => {
      actor.current = undefined;
    };
  }, [accountId]);
  useEffect(() => {
    setLoaded(null);
    setError(null);
    setAwards({});
    setFeedback("");
    setJustification("");
    setProposalId(null);
    setConfirm(false);
    setBusy(false);
    setAnalyzing(false);
    setJobId(null);
    dirty.current = false;
    analysisKey.current = null;
  }, [key]);
  useEffect(() => {
    let active = true;
    const currentActor = accountId;
    void getTeacherGradingContextFn({ data: { attemptId } })
      .then((result) => {
        if (!active || actor.current !== currentActor) return;
        if (!result.ok) {
          setError(result.message);
          if (result.code === "FORBIDDEN") setLoaded(null);
          return;
        }
        const context = result.data;
        setLoaded({ key, context });
        setError(null);
        if (!dirty.current) {
          const existing = context.attempt.releasedResult?.items;
          setAwards(
            Object.fromEntries(
              context.objective.items.map((item) => [
                item.questionId,
                String(
                  existing?.find((row) => row.questionId === item.questionId)?.awardedPoints ??
                    item.awardedPoints,
                ),
              ]),
            ),
          );
          setFeedback(context.attempt.releasedResult?.feedback ?? "");
          setProposalId(null);
          setJustification("");
        }
      })
      .catch(() => {
        if (active && actor.current === currentActor)
          setError("Não foi possível carregar a correção.");
      });
    return () => {
      active = false;
    };
  }, [attemptId, accountId, key, cycle]);
  const context = loaded?.key === key ? loaded.context : null;
  const selectProposal = (value: string) => {
    if (!context) return;
    const proposal = context.proposals.find((row) => row.id === value && row.status === "ready");
    setProposalId(proposal?.id ?? null);
    setAwards(
      Object.fromEntries(
        (proposal?.items ?? context.objective.items).map((item) => [
          item.questionId,
          String(item.awardedPoints),
        ]),
      ),
    );
    setJustification("");
    dirty.current = true;
  };
  const validatedRelease = () => {
    if (!context) return null;
    if (
      context.questions.some(
        (q) =>
          !awards[q.id]?.trim() ||
          !Number.isFinite(Number(awards[q.id])) ||
          Number(awards[q.id]) < 0 ||
          Number(awards[q.id]) > q.points,
      )
    ) {
      setError("Informe pontos entre zero e o máximo de cada questão.");
      return null;
    }
    const parsed = gradeReleaseSchema.safeParse({
      attemptId,
      proposalId,
      expectedRevision: context.attempt.revision,
      awardedPoints: Object.fromEntries(
        Object.entries(awards).map(([id, value]) => [id, Number(value)]),
      ),
      feedback,
      ...(justification ? { justification } : {}),
    });
    if (!parsed.success) {
      setError("Confira a pontuação e os comentários da revisão.");
      return null;
    }
    return parsed.data;
  };
  const approve = async () => {
    const data = validatedRelease();
    if (!data) return;
    setBusy(true);
    setError(null);
    const currentActor = accountId;
    try {
      const result = await releaseAssessmentGradeFn({ data });
      if (actor.current !== currentActor) return;
      if (!result.ok) {
        setError(result.message);
        return;
      }
      dirty.current = false;
      setConfirm(false);
      toast.success("Nota liberada.");
      refresh();
      onReleased?.();
    } catch {
      if (actor.current === currentActor)
        setError("Não foi possível confirmar a liberação. Seus ajustes foram mantidos.");
    } finally {
      if (actor.current === currentActor) setBusy(false);
    }
  };
  const analyze = async () => {
    analysisKey.current ??= crypto.randomUUID();
    setAnalyzing(true);
    setError(null);
    const currentActor = accountId;
    try {
      const result = await requestAttemptAnalysisFn({
        data: { attemptId, idempotencyKey: analysisKey.current },
      });
      if (actor.current !== currentActor) return;
      if (!result.ok) {
        setError(result.message);
        return;
      }
      analysisKey.current = null;
      setJobId(result.data.id);
      onJob?.(result.data);
    } catch {
      if (actor.current === currentActor)
        setError("Não foi possível confirmar a análise. Tente novamente para recuperar a tarefa.");
    } finally {
      if (actor.current === currentActor) setAnalyzing(false);
    }
  };
  return (
    <div className="space-y-4">
      <FormError error={confirm ? null : error} />
      {!context ? (
        <p role="status">Carregando correção…</p>
      ) : (
        <>
          <Panel title={`Correção · tentativa ${context.attempt.seq}`}>
            <div className="space-y-3 text-sm">
              <p>{context.assessment.title}</p>
              <p>
                {context.attempt.releasedResult
                  ? `Nota liberada: ${context.attempt.releasedResult.score.toFixed(1)} / ${context.attempt.releasedResult.maxScore}`
                  : "Nota ainda não liberada."}
              </p>
              <p className="text-muted-foreground">
                Objetivas usam o gabarito do servidor. Pontos por rubrica são sugestões até sua
                aprovação.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" onClick={refresh}>
                  Recarregar correção e manter ajustes
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={analyzing}
                  onClick={() => void analyze()}
                >
                  {analyzing ? "Solicitando análise…" : "Solicitar nova análise"}
                </Button>
              </div>
              <Field label="Proposta para revisão">
                <select
                  aria-label="Proposta para revisão"
                  className={fieldClass}
                  value={proposalId ?? ""}
                  onChange={(event) => selectProposal(event.target.value)}
                >
                  <option value="">Correção manual com gabarito objetivo</option>
                  {context.proposals.map((proposal) => (
                    <option
                      key={proposal.id}
                      value={proposal.id}
                      disabled={proposal.status !== "ready"}
                    >
                      Sugestão {proposal.version} ·{" "}
                      {proposal.status === "ready"
                        ? "Pronta para revisão"
                        : proposal.status === "failed"
                          ? "Interrompida"
                          : "Em processamento"}
                    </option>
                  ))}
                </select>
              </Field>
              {proposalId && (
                <p className="font-semibold">
                  Sugestão selecionada para revisão. A nota depende da sua aprovação.
                </p>
              )}
            </div>
          </Panel>
          <AiJobStatus jobId={jobId} onFinished={refresh} />
          {context.questions.map((question, index) => (
            <Panel key={question.id} title={`Questão ${index + 1} · ${question.points} pontos`}>
              <div className="space-y-3 text-sm">
                <p className="whitespace-pre-wrap font-semibold">{question.q}</p>
                <p className="whitespace-pre-wrap">
                  <strong>Resposta do aluno: </strong>
                  {context.attempt.responses[question.id]?.trim()
                    ? context.attempt.responses[question.id]
                    : "Sem resposta"}
                </p>
                {question.kind === "essay" ? (
                  <p className="whitespace-pre-wrap">
                    <strong>Rubrica: </strong>
                    {question.answerKey.rubric}
                  </p>
                ) : (
                  <p>
                    <strong>Gabarito: </strong>
                    {question.answerKey.correctAnswer ??
                      question.answerKey.acceptedAnswers.join(" / ")}
                  </p>
                )}
                {proposalId && (
                  <p className="whitespace-pre-wrap text-muted-foreground">
                    {
                      context.proposals
                        .find((row) => row.id === proposalId)
                        ?.items.find((item) => item.questionId === question.id)?.feedback
                    }
                  </p>
                )}
                <Field label={`Pontos da questão ${index + 1}`}>
                  <input
                    className={fieldClass}
                    type="number"
                    min={0}
                    max={question.points}
                    step="any"
                    disabled={busy}
                    value={awards[question.id] ?? ""}
                    onChange={(event) => {
                      setAwards((old) => ({ ...old, [question.id]: event.target.value }));
                      dirty.current = true;
                    }}
                  />
                </Field>
                <details>
                  <summary className="cursor-pointer text-muted-foreground">
                    Fontes preservadas da questão
                  </summary>
                  {context.sources
                    .filter((source) => question.sourceIds.includes(source.id))
                    .map((source) => (
                      <p
                        key={source.id}
                        className="mt-2 whitespace-pre-wrap break-words rounded-lg bg-muted p-3"
                      >
                        {source.page ? `Página ${source.page}\n` : ""}
                        {source.text}
                      </p>
                    ))}
                </details>
              </div>
            </Panel>
          ))}
          <Field label="Comentário para o aluno">
            <textarea
              className={fieldClass}
              rows={4}
              value={feedback}
              maxLength={20000}
              disabled={busy}
              onChange={(event) => {
                setFeedback(event.target.value);
                dirty.current = true;
              }}
            />
          </Field>
          <Field label="Justificativa dos ajustes">
            <textarea
              className={fieldClass}
              rows={3}
              value={justification}
              maxLength={10000}
              disabled={busy}
              onChange={(event) => {
                setJustification(event.target.value);
                dirty.current = true;
              }}
            />
          </Field>
          <p className="text-xs text-muted-foreground">
            Justifique pontuações diferentes do gabarito ou da sugestão selecionada. Respostas em
            branco recebem zero ponto.
          </p>
          <Button
            type="button"
            disabled={busy}
            onClick={() => {
              if (validatedRelease()) {
                setError(null);
                setConfirm(true);
              }
            }}
          >
            Liberar nota ao aluno
          </Button>
          <Dialog
            open={confirm}
            onOpenChange={(value) => {
              if (!busy) setConfirm(value);
            }}
          >
            <DialogContent className="w-[calc(100%-24px)] sm:max-w-lg">
              <DialogHeader>
                <DialogTitle>Liberar nota ao aluno</DialogTitle>
                <DialogDescription>
                  Confirme que revisou as respostas, os pontos e o comentário. A nota aprovada
                  ficará disponível ao aluno conforme as regras da atividade.
                </DialogDescription>
              </DialogHeader>
              <FormError error={error} />
              <Button disabled={busy} onClick={() => void approve()}>
                {busy ? "Confirmando…" : "Confirmar liberação"}
              </Button>
            </DialogContent>
          </Dialog>
        </>
      )}
    </div>
  );
}
