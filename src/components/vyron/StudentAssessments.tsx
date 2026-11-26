import { useEffect, useRef, useState } from "react";
import { Link, useBlocker } from "@tanstack/react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { getStudentAssessmentFn, listStudentAssessmentsFn } from "@/lib/assessments.functions";
import type {
  PublicAssessment,
  StudentActivity,
  StudentAssessmentLibrary,
} from "@/lib/assessments/contracts";
import { useAssessmentAttempt } from "@/hooks/useAssessmentAttempt";
import { AssessmentPaper } from "./AssessmentPaper";
import { AssessmentResult } from "./ai/AssessmentResult";
import { useAccount } from "./AuthProvider";
import { FormError } from "./academy/forms";
import { PageHead, Panel, Tabs, Tag } from "./ui";
import { useDemo } from "./store";

export function AssessmentRunner({
  assessment,
  activity,
  initialAttemptId,
  onBack,
  onChange,
}: {
  assessment: PublicAssessment;
  activity: StudentActivity;
  initialAttemptId?: string | undefined;
  onBack: () => void;
  onChange: () => void;
}) {
  const [selectedAttempt, setSelectedAttempt] = useState(
    initialAttemptId ?? activity.attempts.at(-1)?.id ?? null,
  );
  const state = useAssessmentAttempt(assessment.id, selectedAttempt, onChange),
    [confirm, setConfirm] = useState(false),
    [, tick] = useState(0);
  const attempt = state.attempt,
    active = attempt?.status === "active";
  const expired = useRef<string | null>(null);
  const blocker = useBlocker({
    shouldBlockFn: () => state.unsaved || state.saving,
    enableBeforeUnload: state.unsaved || state.saving,
    withResolver: true,
  });
  useEffect(() => {
    const timer = window.setInterval(() => tick((value) => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const remaining = attempt
    ? Math.max(0, Math.ceil((Date.parse(attempt.deadlineAt) - state.serverNow()) / 1000))
    : null;
  useEffect(() => {
    if (!active || remaining !== 0 || state.loading || state.busy || expired.current === attempt.id)
      return;
    expired.current = attempt.id;
    void state.refreshExpiration();
  }, [active, remaining, state.loading, state.busy, attempt?.id]);
  const answered = assessment.questions.filter((q) => state.responses[q.id]?.trim()).length;
  const finish = async () => {
    const saved = await state.finish();
    setConfirm(false);
    if (saved) toast.success("Avaliação entregue. Aguarde a liberação do resultado.");
  };
  const count = Math.max(activity.attemptCount, attempt?.seq ?? 0),
    due = activity.audience.dueAt,
    canStart =
      activity.available &&
      count < assessment.rules.attempts &&
      (!due || Date.parse(due) > (attempt ? state.serverNow() : Date.now()));
  const back = async () => {
    if ((!state.unsaved && !state.saving) || (await state.flush())) onBack();
  };
  return (
    <div className="student-assessment space-y-4">
      <PageHead
        title={assessment.title}
        sub={`${assessment.kind === "exam" ? "Prova" : "Exercício"} com nota máxima ${assessment.rules.maxScore} · ${count} de ${assessment.rules.attempts} tentativas usadas`}
      >
        <Button
          variant="outline"
          disabled={state.busy || state.loading}
          onClick={() => void back()}
        >
          Voltar às avaliações
        </Button>
      </PageHead>
      <FormError error={state.error} />
      {state.loading && <p role="status">Carregando tentativa…</p>}
      {state.error && (
        <div className="flex flex-wrap gap-2">
          {state.conflict ? (
            <>
              <Button
                variant="outline"
                disabled={state.busy || state.saving}
                onClick={() => void state.reload()}
              >
                Recarregar respostas confirmadas
              </Button>
              <Button disabled={state.busy || state.saving} onClick={() => void state.reapply()}>
                Recarregar e reaplicar minhas alterações
              </Button>
            </>
          ) : (
            <Button
              variant="outline"
              disabled={state.busy || state.saving}
              onClick={() => void state.retry()}
            >
              Tentar salvar novamente
            </Button>
          )}
        </div>
      )}
      {activity.attempts.length > 1 && (
        <label className="block text-sm">
          Tentativa
          <select
            aria-label="Tentativa"
            className="assessment-input mt-1"
            value={selectedAttempt ?? ""}
            disabled={state.unsaved || state.saving || state.busy}
            onChange={(event) => setSelectedAttempt(event.target.value)}
          >
            {activity.attempts.map((item) => (
              <option key={item.id} value={item.id}>
                {item.seq} ·{" "}
                {item.status === "active"
                  ? "Em andamento"
                  : item.releasedScore === null
                    ? "Aguardando correção"
                    : "Resultado liberado"}
              </option>
            ))}
          </select>
        </label>
      )}
      {!attempt && !state.loading && (
        <Panel title="Antes de começar">
          <p className="whitespace-pre-wrap text-sm">
            {assessment.instructions || "Responda às questões com atenção."}
          </p>
          <p className="mt-3 text-sm text-muted-foreground">
            {assessment.questions.length} questões · {assessment.rules.durationMinutes} minutos ·{" "}
            {assessment.rules.allowConsultation ? "Consulta permitida" : "Sem consulta"}
          </p>
          <p className="mt-2 text-xs text-muted-foreground">
            O tempo começa quando o servidor confirmar o início.
          </p>
        </Panel>
      )}
      {active && (
        <div className="flex flex-wrap justify-between gap-3 rounded-lg border border-border p-3">
          <p aria-label="Tempo restante" className="font-semibold">
            Tempo restante:{" "}
            {Math.floor((remaining ?? 0) / 60)
              .toString()
              .padStart(2, "0")}
            :{((remaining ?? 0) % 60).toString().padStart(2, "0")}
          </p>
          <p role="status" className="text-sm">
            {state.saving
              ? "Salvando respostas…"
              : state.unsaved
                ? "Respostas ainda não confirmadas"
                : "Todas as respostas confirmadas"}
          </p>
          <p className="text-xs text-muted-foreground">
            {assessment.rules.allowConsultation ? "Consulta permitida" : "Sem consulta"} ·
            Encerramento controlado pelo servidor
          </p>
        </div>
      )}
      {attempt?.status === "submitted" && (
        <>
          <p className="text-sm">
            Entrega registrada em {new Date(attempt.finishedAt!).toLocaleString("pt-BR")} ·{" "}
            {attempt.answered} respondidas · {attempt.unanswered} em branco
          </p>
          <AssessmentResult result={attempt.releasedResult} />
          <Button variant="outline" disabled={state.loading} onClick={() => void state.reload()}>
            Atualizar resultado
          </Button>
        </>
      )}
      {!active && !state.loading && (
        <div className="space-y-3">
          {canStart ? (
            <Button
              disabled={state.busy}
              onClick={() => {
                void state.start().then((next) => {
                  if (next) setSelectedAttempt(next.id);
                });
              }}
            >
              {attempt || count ? "Refazer avaliação" : "Começar avaliação"}
            </Button>
          ) : (
            <p className="text-sm text-muted-foreground">
              {count >= assessment.rules.attempts
                ? "Todas as tentativas disponíveis foram utilizadas."
                : "Esta atividade está fora da janela de entrega ou aguarda os requisitos de liberação."}
            </p>
          )}
        </div>
      )}
      {(active || attempt?.status === "submitted") && (
        <AssessmentPaper
          assessment={assessment}
          responses={state.responses}
          onRespond={state.respond}
          disabled={!active || state.busy || state.loading || remaining === 0}
        />
      )}
      {active && (
        <Button
          disabled={state.busy || state.loading || remaining === 0}
          onClick={() => setConfirm(true)}
        >
          Finalizar avaliação
        </Button>
      )}
      <Dialog
        open={confirm}
        onOpenChange={(value) => {
          if (!state.busy) setConfirm(value);
        }}
      >
        <DialogContent className="w-[calc(100%-24px)]">
          <DialogHeader>
            <DialogTitle>Finalizar avaliação?</DialogTitle>
            <DialogDescription>
              {answered === assessment.questions.length
                ? "Todas as questões foram respondidas."
                : `${assessment.questions.length - answered} questão(ões) ainda sem resposta.`}{" "}
              Após finalizar, esta tentativa não poderá ser alterada.
            </DialogDescription>
          </DialogHeader>
          <Button variant="outline" disabled={state.busy} onClick={() => setConfirm(false)}>
            Continuar respondendo
          </Button>
          <Button disabled={state.busy} onClick={() => void finish()}>
            {state.busy ? "Confirmando entrega…" : "Confirmar finalização"}
          </Button>
        </DialogContent>
      </Dialog>
      <Dialog
        open={blocker.status === "blocked"}
        onOpenChange={(value) => {
          if (!value && blocker.status === "blocked") blocker.reset();
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Respostas ainda não confirmadas</DialogTitle>
            <DialogDescription>
              Salve suas respostas antes de sair desta atividade.
            </DialogDescription>
          </DialogHeader>
          <Button variant="outline" onClick={() => blocker.status === "blocked" && blocker.reset()}>
            Continuar na avaliação
          </Button>
          <Button
            disabled={state.saving || state.busy}
            onClick={() => {
              void state.flush().then((saved) => {
                if (saved && blocker.status === "blocked") blocker.proceed();
              });
            }}
          >
            Salvar e sair
          </Button>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ActivityDetails({
  id,
  initialAttemptId,
  onBack,
}: {
  id: string;
  initialAttemptId?: string | undefined;
  onBack: () => void;
}) {
  const { account } = useAccount();
  const [loaded, setLoaded] = useState<{
      key: string;
      activity: StudentActivity;
      assessment: PublicAssessment | null;
    } | null>(null),
    [error, setError] = useState<string | null>(null),
    [loading, setLoading] = useState(true),
    [cycle, setCycle] = useState(0);
  const key = `${account?.id}:${id}`,
    data = loaded?.key === key ? loaded : null;
  useEffect(() => {
    let active = true;
    setError(null);
    setLoading(true);
    void listStudentAssessmentsFn({ data: { versionId: id, limit: 1 } })
      .then(async (result) => {
        if (!active) return;
        if (!result.ok) {
          setError(result.message);
          setLoaded(null);
          return;
        }
        const activity = result.data.activities[0];
        if (!activity) {
          setError("Esta atividade está indisponível para sua conta.");
          setLoaded(null);
          return;
        }
        if (!activity.available) {
          setLoaded({ key, activity, assessment: null });
          return;
        }
        const publicResult = await getStudentAssessmentFn({ data: { versionId: id } });
        if (!active) return;
        if (!publicResult.ok) {
          setError(publicResult.message);
          setLoaded(null);
          return;
        }
        setLoaded({ key, activity, assessment: publicResult.data });
      })
      .catch(() => {
        if (active) setError("Não foi possível carregar esta atividade.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [key, id, cycle]);
  return (
    <>
      <FormError error={error} />
      {loading && !data && <p role="status">Carregando atividade…</p>}
      {data?.assessment ? (
        <AssessmentRunner
          key={key}
          assessment={data.assessment}
          activity={data.activity}
          initialAttemptId={initialAttemptId}
          onBack={onBack}
          onChange={() => setCycle((value) => value + 1)}
        />
      ) : (
        <Panel title={data?.activity.title ?? "Atividade"}>
          <p className="text-sm">
            {data
              ? `Disponibilidade: ${new Date(data.activity.audience.availableAt).toLocaleString("pt-BR")}. ${data.activity.audience.releaseRule === "lesson_completed" ? "Conclua as aulas vinculadas para liberar a atividade." : data.activity.audience.releaseRule === "live_ended" ? "A atividade será liberada após o encerramento da aula ao vivo." : "Aguarde a data de liberação."}`
              : "Nenhuma questão foi carregada."}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setCycle((value) => value + 1)}>
              Atualizar disponibilidade
            </Button>
            <Button variant="outline" onClick={onBack}>
              Voltar às avaliações
            </Button>
          </div>
        </Panel>
      )}
    </>
  );
}
export function StudentAssessments({
  initialId,
  initialAttemptId,
  courseId,
  lessonId,
}: {
  initialId?: string;
  initialAttemptId?: string | undefined;
  courseId?: string;
  lessonId?: string;
}) {
  const { account } = useAccount(),
    [selected, setSelected] = useState(initialId ?? null),
    [tab, setTab] = useState("Todas"),
    [cursor, setCursor] = useState<string | undefined>(),
    [history, setHistory] = useState<(string | undefined)[]>([]),
    [cycle, setCycle] = useState(0),
    [loaded, setLoaded] = useState<{ key: string; value: StudentAssessmentLibrary } | null>(null),
    [error, setError] = useState<string | null>(null);
  const key = `${account?.id}:${courseId}:${lessonId}:${cursor}`,
    data = loaded?.key === key ? loaded.value : null;
  useEffect(() => {
    setSelected(initialId ?? null);
  }, [initialId, account?.id]);
  useEffect(() => {
    let active = true;
    setError(null);
    void listStudentAssessmentsFn({
      data: {
        limit: 20,
        ...(courseId ? { courseId } : {}),
        ...(lessonId ? { lessonId } : {}),
        ...(cursor ? { cursor } : {}),
      },
    })
      .then((result) => {
        if (!active) return;
        if (result.ok) setLoaded({ key, value: result.data });
        else {
          setLoaded(null);
          setError(result.message);
        }
      })
      .catch(() => {
        if (active) setError("Não foi possível listar suas atividades.");
      });
    return () => {
      active = false;
    };
  }, [key, courseId, lessonId, cursor, cycle]);
  if (selected)
    return (
      <ActivityDetails
        key={`${account?.id}:${selected}`}
        id={selected}
        initialAttemptId={initialAttemptId}
        onBack={() => {
          setSelected(null);
          setCycle((value) => value + 1);
        }}
      />
    );
  const status = (item: StudentActivity) =>
    item.attempts.some((a) => a.status === "active")
      ? "Em andamento"
      : item.attemptCount
        ? "Concluídas"
        : item.audience.dueAt && Date.parse(item.audience.dueAt) <= Date.parse(data!.serverNow)
          ? "Prazo encerrado"
          : item.available
            ? "Disponíveis"
            : "Aguardando liberação";
  const rows = data?.activities.filter((item) => tab === "Todas" || status(item) === tab) ?? [];
  return (
    <div className="space-y-4">
      <PageHead title={lessonId ? "Atividades desta aula" : "Avaliações e Exercícios"}>
        <Button variant="outline" onClick={() => setCycle((value) => value + 1)}>
          Atualizar atividades
        </Button>
      </PageHead>
      <FormError error={error} />
      <Tabs
        items={["Todas", "Disponíveis", "Em andamento", "Concluídas"]}
        value={tab}
        onChange={setTab}
      />
      {!data && !error && <p role="status">Carregando atividades…</p>}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {rows.map((item) => (
          <article key={item.id} className="min-w-0 rounded-lg border border-border bg-card p-4">
            <Tag>{status(item)}</Tag>
            <h2 className="mt-3 break-words text-lg font-semibold">{item.title}</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              {item.kind === "exam" ? "Prova" : "Exercício"} · {item.rules.durationMinutes} min ·{" "}
              {item.attemptCount}/{item.rules.attempts} tentativas
            </p>
            <p className="mt-2 text-xs text-muted-foreground">
              Prazo:{" "}
              {item.audience.dueAt
                ? new Date(item.audience.dueAt).toLocaleString("pt-BR")
                : "Sem prazo de entrega"}
            </p>
            {item.attempts.at(-1)?.status === "submitted" && (
              <p className="mt-3 text-sm">
                {item.attempts.at(-1)!.releasedScore === null
                  ? "Aguardando correção do professor"
                  : `Nota liberada: ${item.attempts.at(-1)!.releasedScore!.toLocaleString("pt-BR")} / ${item.rules.maxScore}`}
              </p>
            )}
            <Button className="mt-4" onClick={() => setSelected(item.id)}>
              Abrir atividade
            </Button>
            <Button asChild variant="ghost" className="mt-4">
              <Link to="/prova/$id" params={{ id: item.id }}>
                Abrir em página própria
              </Link>
            </Button>
          </article>
        ))}
      </div>
      {data && !rows.length && <Panel>Nenhuma atividade nesta categoria.</Panel>}
      <div className="flex flex-wrap gap-2">
        {history.length > 0 && (
          <Button
            variant="outline"
            onClick={() => {
              setCursor(history.at(-1));
              setHistory((old) => old.slice(0, -1));
            }}
          >
            Atividades anteriores
          </Button>
        )}
        {data?.nextCursor && (
          <Button
            variant="outline"
            onClick={() => {
              setHistory((old) => [...old, cursor]);
              setCursor(data.nextCursor!);
            }}
          >
            Próximas atividades
          </Button>
        )}
      </div>
      {!lessonId && <LegacyAssessmentArchive />}
    </div>
  );
}
function LegacyAssessmentArchive() {
  const { publicAssessments, attempts } = useDemo();
  if (!publicAssessments.length) return null;
  return (
    <Panel title="Arquivo de avaliações anteriores">
      <p className="mb-3 text-sm text-muted-foreground">
        Registros anteriores estão disponíveis para consulta.
      </p>
      <ul className="space-y-3">
        {publicAssessments.map((item) => {
          const last = attempts[item.id]?.at(-1);
          return (
            <li key={item.id}>
              <p className="font-semibold">{item.title || "Avaliação anterior"}</p>
              <p className="text-sm">
                {!last?.finishedAt
                  ? "Nenhuma entrega registrada."
                  : last.pending || last.score === undefined
                    ? "Aguardando correção do professor"
                    : `Nota liberada: ${last.score.toLocaleString("pt-BR")}`}
              </p>
              {last?.feedback && <p className="whitespace-pre-wrap text-sm">{last.feedback}</p>}
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
