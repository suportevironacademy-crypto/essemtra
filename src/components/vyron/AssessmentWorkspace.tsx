import { useCallback, useEffect, useRef, useState } from "react";
import { z } from "zod";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  getGenerationSourcesFn,
  getTeacherAssessmentFn,
  getTeacherPublicationFn,
  listTeacherAssessmentsFn,
  saveAssessmentDraftFn,
} from "@/lib/assessments.functions";
import { assessmentDraftSchema } from "@/lib/assessments/contracts";
import type {
  AssessmentDraft,
  GenerationRequest,
  PublishedVersion,
  QuestionDraft,
  TeacherAssessmentLibrary,
} from "@/lib/assessments/contracts";
import type { AiJob, AiScope } from "@/lib/ai/contracts";
import { publicQuestions } from "@/lib/assessments/model";
import { useAccount } from "./AuthProvider";
import { Field, fieldClass, FormError } from "./academy/forms";
import { Panel, Tabs, Tag } from "./ui";
import { AssessmentPaper } from "./AssessmentPaper";
import { AiJobStatus } from "./ai/AiJobStatus";
import { AssessmentGenerationForm, defaultAssessmentRules } from "./ai/AssessmentGenerationForm";
import { AssessmentQuestionEditor } from "./ai/AssessmentQuestionEditor";
import { AssessmentPublicationForm } from "./ai/AssessmentPublicationForm";
import { GradeReviewPanel } from "./ai/GradeReviewPanel";
import { TeacherAttemptList } from "./ai/TeacherAttemptList";

export const assessmentWorkspaceSearchSchema = z.object({
  draftId: z.string().uuid().optional(),
  jobId: z.string().uuid().optional(),
  attemptId: z.string().uuid().optional(),
  courseId: z.string().uuid().optional(),
  classId: z.string().uuid().optional(),
  lessonId: z.string().uuid().optional(),
  kind: z.enum(["exam", "exercise"]).optional(),
  tab: z.enum(["generation", "editing", "corrections"]).optional(),
});
export type AssessmentWorkspaceSelection = z.infer<typeof assessmentWorkspaceSearchSchema>;
type Tab = "Geração" | "Edição" | "Correção";
const stateNames = {
  draft: "Rascunho",
  in_review: "Em revisão",
  published: "Publicada",
  archived: "Arquivada",
};
const jobNames = {
  queued: "Na fila",
  running: "Em execução",
  retrying: "Aguardando nova tentativa",
  succeeded: "Concluída",
  failed: "Falhou",
  cancelled: "Cancelada",
};
export function AssessmentWorkspace({
  initial = {},
  onNavigate,
}: {
  initial?: AssessmentWorkspaceSelection;
  onNavigate?: (selection: AssessmentWorkspaceSelection) => void;
}) {
  const { account } = useAccount(),
    accountId = account?.id,
    allowed = !!account?.roles.some((role) => role === "professor" || role === "admin");
  const actor = useRef(accountId);
  actor.current = accountId;
  const navigation = useRef(onNavigate),
    selection = useRef(initial);
  navigation.current = onNavigate;
  const [editor, setEditor] = useState<{ actorId: string; draft: AssessmentDraft } | null>(null),
    [dirty, setDirty] = useState(false),
    dirtyRef = useRef(false);
  const [tab, setTab] = useState<Tab>(
      initial.attemptId || initial.tab === "corrections"
        ? "Correção"
        : initial.draftId
          ? "Edição"
          : "Geração",
    ),
    [selected, setSelected] = useState(0),
    [preview, setPreview] = useState(false);
  const [scope, setScope] = useState<AiScope>({
    ...(initial.courseId ? { courseId: initial.courseId } : {}),
    ...(initial.classId ? { classId: initial.classId } : {}),
    lessonIds: initial.lessonId ? [initial.lessonId] : [],
  });
  const [action, setAction] = useState<GenerationRequest["action"]>("generate"),
    [questionId, setQuestionId] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(false),
    [error, setError] = useState<string | null>(null);
  const [library, setLibrary] = useState<{ key: string; value: TeacherAssessmentLibrary } | null>(
      null,
    ),
    [cycle, setCycle] = useState(0),
    [cursor, setCursor] = useState<string | undefined>(),
    [history, setHistory] = useState<(string | undefined)[]>([]);
  const [jobId, setJobId] = useState<string | null>(initial.jobId ?? null),
    [ready, setReady] = useState<AiJob | null>(null),
    [attemptId, setAttemptId] = useState<string | null>(initial.attemptId ?? null),
    [attemptCycle, setAttemptCycle] = useState(0);
  const [publication, setPublication] = useState<{
      key: string;
      value: PublishedVersion | null;
    } | null>(null),
    [publishing, setPublishing] = useState<AssessmentDraft | null>(null),
    [pendingNavigation, setPendingNavigation] = useState<{ id: string | null } | null>(null);
  const readEpoch = useRef(0),
    opened = useRef(""),
    openSerial = useRef(0),
    autoOpenAt = useRef(0),
    finished = useRef("");
  const draft = editor && editor.actorId === accountId ? editor.draft : null;
  const libraryKey = `${accountId}:${initial.courseId}:${initial.lessonId}:${cursor}`,
    data = library?.key === libraryKey ? library.value : null;
  const publicationKey = `${accountId}:${draft?.id}:${draft?.revision}`,
    live = publication?.key === publicationKey ? publication.value : null;
  const navigate = useCallback((patch: AssessmentWorkspaceSelection) => {
    selection.current = { ...selection.current, ...patch };
    navigation.current?.(selection.current);
  }, []);
  const refresh = useCallback(() => setCycle((value) => value + 1), []);
  useEffect(() => {
    actor.current = accountId;
    return () => {
      actor.current = undefined;
      readEpoch.current++;
    };
  }, [accountId]);
  useEffect(() => {
    setEditor(null);
    setDirty(false);
    dirtyRef.current = false;
    setError(null);
    setLibrary(null);
    setJobId(initial.jobId ?? null);
    setReady(null);
    setCursor(undefined);
    setHistory([]);
    opened.current = "";
    finished.current = "";
  }, [accountId]);
  useEffect(() => {
    selection.current = initial;
  }, [initial]);
  const loadDraft = useCallback(
    async (id: string, updateUrl = true): Promise<AssessmentDraft | null> => {
      if (!accountId) return null;
      const epoch = ++readEpoch.current,
        currentActor = accountId;
      setLoading(true);
      setError(null);
      setEditor(null);
      try {
        const result = await getTeacherAssessmentFn({ data: { id } });
        if (actor.current !== currentActor || epoch !== readEpoch.current) return null;
        if (!result.ok) {
          setError(result.message);
          return null;
        }
        opened.current = `${currentActor}:${result.data.id}`;
        openSerial.current++;
        setEditor({ actorId: currentActor, draft: result.data });
        setDirty(false);
        dirtyRef.current = false;
        setSelected(0);
        setPreview(false);
        setTab("Edição");
        setReady(null);
        if (updateUrl) navigate({ draftId: result.data.id });
        return result.data;
      } catch {
        if (actor.current === currentActor && epoch === readEpoch.current)
          setError("Não foi possível carregar a avaliação.");
        return null;
      } finally {
        if (actor.current === currentActor && epoch === readEpoch.current) setLoading(false);
      }
    },
    [accountId, navigate],
  );
  useEffect(() => {
    if (allowed && initial.draftId && opened.current !== `${accountId}:${initial.draftId}`)
      void loadDraft(initial.draftId, false);
  }, [allowed, accountId, initial.draftId, loadDraft]);
  useEffect(() => {
    if (initial.attemptId) {
      setAttemptId(initial.attemptId);
      setTab("Correção");
    }
    if (initial.jobId) setJobId(initial.jobId);
  }, [initial.attemptId, initial.jobId]);
  useEffect(() => {
    if (!allowed) return;
    let active = true;
    void listTeacherAssessmentsFn({
      data: {
        limit: 20,
        ...(cursor ? { cursor } : {}),
        ...(initial.courseId ? { courseId: initial.courseId } : {}),
        ...(initial.lessonId ? { lessonId: initial.lessonId } : {}),
      },
    })
      .then((result) => {
        if (!active) return;
        if (!result.ok) {
          setError(result.message);
          if (result.code === "FORBIDDEN") setEditor(null);
          return;
        }
        setLibrary({ key: libraryKey, value: result.data });
        setJobId(
          (old) =>
            old ??
            result.data.jobs.find((item) =>
              ["queued", "running", "retrying"].includes(item.job.status),
            )?.job.id ??
            null,
        );
      })
      .catch(() => {
        if (active) setError("Não foi possível carregar a biblioteca de avaliações.");
      });
    return () => {
      active = false;
    };
  }, [allowed, accountId, libraryKey, initial.courseId, initial.lessonId, cursor, cycle]);
  useEffect(() => {
    if (!draft?.revision) {
      setPublication(null);
      return;
    }
    let active = true;
    const currentActor = accountId;
    void getTeacherPublicationFn({ data: { draftId: draft.id } })
      .then((result) => {
        if (!active || actor.current !== currentActor) return;
        if (result.ok) setPublication({ key: publicationKey, value: result.data });
        else if (result.code === "FORBIDDEN") {
          setEditor(null);
          setError(result.message);
        }
      })
      .catch(() => {
        if (active) setError("Não foi possível consultar a publicação desta avaliação.");
      });
    return () => {
      active = false;
    };
  }, [draft?.id, draft?.revision, accountId, publicationKey]);
  const scopeChanged = useCallback(
    (next: AiScope) =>
      setScope((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next)),
    [],
  );
  const updateDraft = (next: AssessmentDraft) => {
    if (!accountId) return;
    setEditor({ actorId: accountId, draft: next });
    setDirty(true);
    dirtyRef.current = true;
  };
  const save = async (): Promise<AssessmentDraft | null> => {
    if (!draft || !accountId) return null;
    const parsed = assessmentDraftSchema.safeParse(draft);
    if (!parsed.success) {
      setError("Confira as questões, fontes, pontuação e campos da avaliação.");
      return null;
    }
    const currentActor = accountId;
    setBusy(true);
    setError(null);
    try {
      const result = await saveAssessmentDraftFn({ data: parsed.data });
      if (actor.current !== currentActor) return null;
      if (!result.ok) {
        setError(result.message);
        if (result.code === "FORBIDDEN") setEditor(null);
        return null;
      }
      setEditor({ actorId: currentActor, draft: result.data });
      opened.current = `${currentActor}:${result.data.id}`;
      setDirty(false);
      dirtyRef.current = false;
      navigate({ draftId: result.data.id });
      refresh();
      toast.success("Rascunho salvo.");
      return result.data;
    } catch {
      if (actor.current === currentActor)
        setError("Não foi possível confirmar o salvamento. Suas alterações foram mantidas.");
      return null;
    } finally {
      if (actor.current === currentActor) setBusy(false);
    }
  };
  const openPublication = async () => {
    if (!draft || !assessmentDraftSchema.safeParse(draft).success) {
      setError("Confira as questões, fontes, pontuação e campos antes de publicar.");
      return;
    }
    const saved =
      dirty || !draft.revision || draft.state === "published" || draft.state === "archived"
        ? await save()
        : draft;
    if (saved) setPublishing(saved);
  };
  const reset = () => {
    readEpoch.current++;
    openSerial.current++;
    opened.current = "";
    setEditor(null);
    setDirty(false);
    dirtyRef.current = false;
    setTab("Geração");
    setAction("generate");
    setError(null);
    setPublication(null);
    setAttemptId(null);
    navigate({ draftId: undefined, attemptId: undefined, tab: "generation" });
  };
  const askOpen = (id: string | null) => {
    if (dirtyRef.current) setPendingNavigation({ id });
    else if (id) void loadDraft(id);
    else reset();
  };
  const loadSources = async (manual: boolean) => {
    const target =
      !manual && draft
        ? {
            courseId: draft.courseId,
            ...(draft.classId ? { classId: draft.classId } : {}),
            lessonIds: draft.lessonIds,
          }
        : scope;
    const currentActor = accountId;
    setBusy(true);
    setError(null);
    try {
      const result = await getGenerationSourcesFn({ data: target });
      if (!currentActor || actor.current !== currentActor) return;
      if (!result.ok) {
        setError(result.message);
        return;
      }
      if (!result.data.length || !target.courseId) {
        setError("Cadastre conteúdo oficial nas aulas selecionadas antes de criar questões.");
        return;
      }
      if (manual) {
        const next: AssessmentDraft = {
          id: crypto.randomUUID(),
          revision: 0,
          state: "draft",
          courseId: target.courseId,
          classId: target.classId ?? null,
          lessonIds: target.lessonIds,
          title: "Nova avaliação",
          instructions: "",
          kind: initial.kind ?? "exam",
          rules: { ...defaultAssessmentRules },
          questions: [],
          sources: result.data,
          parentVersionId: null,
          origin: null,
        };
        updateDraft(next);
        opened.current = `${currentActor}:${next.id}`;
        openSerial.current++;
        setTab("Edição");
        setSelected(0);
      } else if (draft)
        updateDraft({
          ...draft,
          sources: [
            ...new Map(
              [...draft.sources, ...result.data].map((source) => [source.id, source]),
            ).values(),
          ],
        });
    } catch {
      if (actor.current === currentActor) setError("Não foi possível carregar as fontes oficiais.");
    } finally {
      if (actor.current === currentActor) setBusy(false);
    }
  };
  const addQuestion = () => {
    if (!draft || draft.questions.length >= 60) return;
    const question: QuestionDraft = {
      id: crypto.randomUUID(),
      kind: "multiple_choice",
      q: "",
      options: ["", ""],
      points: 1,
      difficulty: "medium",
      topic: "",
      sourceIds: draft.sources[0] ? [draft.sources[0].id] : [],
      answerKey: {
        correctAnswer: null,
        acceptedAnswers: [],
        caseSensitive: false,
        rubric: "",
        explanation: "",
      },
    };
    updateDraft({ ...draft, questions: [...draft.questions, question] });
    setSelected(draft.questions.length);
  };
  const questionAction = (index: number, operation: "up" | "down" | "copy" | "delete") => {
    if (!draft) return;
    const questions = [...draft.questions],
      current = questions[index];
    if (!current) return;
    if (operation === "delete") {
      questions.splice(index, 1);
      setSelected(Math.max(0, index - 1));
    } else if (operation === "copy") {
      if (questions.length >= 60) return;
      questions.splice(index + 1, 0, { ...current, id: crypto.randomUUID() });
      setSelected(index + 1);
    } else {
      const target = index + (operation === "up" ? -1 : 1),
        other = questions[target];
      if (!other) return;
      questions[index] = other;
      questions[target] = current;
      setSelected(target);
    }
    updateDraft({ ...draft, questions });
  };
  const followJob = useCallback(
    (job: AiJob) => {
      autoOpenAt.current = openSerial.current;
      finished.current = "";
      setJobId(job.id);
      setReady(null);
      navigate({ jobId: job.id });
      refresh();
    },
    [navigate, refresh],
  );
  const taskFinished = useCallback(
    (job: AiJob) => {
      const token = `${job.id}:${job.attemptCount}:${job.status}`;
      if (finished.current === token) return;
      finished.current = token;
      refresh();
      if (job.status === "succeeded" && job.resultRef?.startsWith("assessment:")) {
        const id = job.resultRef.slice("assessment:".length);
        if (!z.string().uuid().safeParse(id).success) return;
        if (!dirtyRef.current && autoOpenAt.current === openSerial.current) void loadDraft(id);
        else setReady(job);
      }
    },
    [loadDraft, refresh],
  );
  const chooseAttempt = (id: string) => {
    setAttemptId(id);
    setTab("Correção");
    navigate({ attemptId: id, tab: "corrections" });
  };
  if (!allowed)
    return (
      <div className="assessment-workspace">
        <FormError error="Esta área exige uma conta de professor ou administrador." />
      </div>
    );
  return (
    <div className="assessment-workspace">
      <div className="assessment-workspace-heading">
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">ÁREA DO PROFESSOR</p>
          <h1 className="mt-1 text-2xl font-bold">Avaliações e Exercícios</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {account?.profile.display_name || "Professor responsável"}
          </p>
          <a
            className="mt-2 inline-block text-sm text-primary underline"
            href="/professor/materiais"
          >
            Materiais e índice do curso
          </a>
        </div>
        <Button type="button" variant="outline" disabled={busy} onClick={() => askOpen(null)}>
          Nova avaliação
        </Button>
      </div>
      <FormError error={error} />
      {loading && <p role="status">Carregando avaliação…</p>}
      {draft && (
        <div className="assessment-toolbar">
          <div className="min-w-0">
            <p className="text-xs text-muted-foreground">
              {dirty
                ? "Alterações não salvas"
                : draft.revision
                  ? `${stateNames[draft.state]} · revisão ${draft.revision}`
                  : "Rascunho não salvo"}
            </p>
            <p className="mt-1 truncate font-semibold">{draft.title}</p>
          </div>
          <div className="assessment-toolbar-actions">
            <Button type="button" variant="outline" disabled={busy} onClick={() => void save()}>
              {busy ? "Salvando…" : "Salvar rascunho"}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setPreview((value) => !value);
                setTab("Edição");
              }}
            >
              {preview ? "Voltar ao editor" : "Pré-visualizar"}
            </Button>
            <Button type="button" disabled={busy} onClick={() => void openPublication()}>
              Publicar avaliação
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setTab("Correção");
                navigate({ tab: "corrections" });
              }}
            >
              Ver entregas
            </Button>
          </div>
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        O processamento continua após sair desta página. Consulte também suas{" "}
        <a className="underline" href="/atividade">
          atividades e notificações
        </a>
        .
      </p>
      <AiJobStatus jobId={jobId} onFinished={taskFinished} />
      {ready?.resultRef && (
        <Panel title="Rascunho gerado disponível">
          <p className="mb-3 text-sm">
            Há alterações no editor. Abra o resultado quando terminar de salvá-las.
          </p>
          <Button
            type="button"
            onClick={() => askOpen(ready.resultRef!.slice("assessment:".length))}
          >
            Abrir resultado gerado
          </Button>
        </Panel>
      )}
      <Tabs
        items={["Geração", "Edição", "Correção"]}
        value={tab}
        onChange={(value) => setTab(value as Tab)}
      />
      {tab === "Geração" && (
        <Panel
          title={
            action === "regenerate_question"
              ? "Regenerar a questão selecionada"
              : action === "append_questions"
                ? "Adicionar questões com IA"
                : action === "create_review"
                  ? "Criar atividade de revisão"
                  : "Criar com fontes oficiais"
          }
        >
          <AssessmentGenerationForm
            key={`${accountId}:${action}:${action === "generate" ? initial.courseId + ":" + initial.lessonId : draft?.id}:${questionId}`}
            draft={draft}
            initialScope={scope}
            initialKind={initial.kind ?? "exam"}
            action={action}
            questionId={questionId}
            onJob={followJob}
            onScopeChange={scopeChanged}
          />
          <div className="mt-5 border-t border-border pt-4">
            <Button
              type="button"
              variant="outline"
              disabled={busy || dirty || !scope.courseId || !scope.lessonIds.length}
              onClick={() => void loadSources(true)}
            >
              Criar avaliação manual com estas fontes
            </Button>
            {dirty && (
              <p className="mt-2 text-sm text-muted-foreground">
                Salve as alterações ou use Nova avaliação antes de criar outro rascunho.
              </p>
            )}
          </div>
        </Panel>
      )}
      {tab === "Edição" &&
        (draft ? (
          <>
            <fieldset disabled={busy} className="min-w-0 space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Título da avaliação">
                  <input
                    className={fieldClass}
                    value={draft.title}
                    maxLength={300}
                    onChange={(event) => updateDraft({ ...draft, title: event.target.value })}
                  />
                </Field>
                <Field label="Categoria da avaliação">
                  <select
                    className={fieldClass}
                    value={draft.kind}
                    onChange={(event) => {
                      const kind = event.target.value as "exam" | "exercise";
                      updateDraft({
                        ...draft,
                        kind,
                        rules: {
                          ...draft.rules,
                          maxScore: kind === "exam" ? 10 : draft.rules.maxScore,
                        },
                      });
                    }}
                  >
                    <option value="exam">Prova</option>
                    <option value="exercise">Exercício</option>
                  </select>
                </Field>
              </div>
              <Field label="Instruções da avaliação">
                <textarea
                  className={fieldClass}
                  rows={3}
                  value={draft.instructions}
                  maxLength={20000}
                  onChange={(event) => updateDraft({ ...draft, instructions: event.target.value })}
                />
              </Field>
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Duração em minutos">
                  <input
                    className={fieldClass}
                    type="number"
                    min={1}
                    max={240}
                    value={draft.rules.durationMinutes}
                    onChange={(event) =>
                      updateDraft({
                        ...draft,
                        rules: { ...draft.rules, durationMinutes: Number(event.target.value) },
                      })
                    }
                  />
                </Field>
                <Field label="Tentativas permitidas">
                  <input
                    className={fieldClass}
                    type="number"
                    min={1}
                    max={100}
                    value={draft.rules.attempts}
                    onChange={(event) =>
                      updateDraft({
                        ...draft,
                        rules: { ...draft.rules, attempts: Number(event.target.value) },
                      })
                    }
                  />
                </Field>
                <Field label="Nota máxima">
                  <input
                    className={fieldClass}
                    type="number"
                    min={0.01}
                    step="any"
                    disabled={draft.kind === "exam"}
                    value={draft.rules.maxScore}
                    onChange={(event) =>
                      updateDraft({
                        ...draft,
                        rules: { ...draft.rules, maxScore: Number(event.target.value) },
                      })
                    }
                  />
                </Field>
              </div>
              <div className="flex flex-wrap gap-4 text-sm">
                {(
                  [
                    { key: "allowConsultation", label: "Permitir consulta" },
                    { key: "reviewAnswers", label: "Permitir revisão das respostas" },
                    { key: "showExplanations", label: "Mostrar explicações na revisão" },
                  ] as const
                ).map(({ key, label }) => (
                  <label key={key} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={draft.rules[key]}
                      onChange={(event) =>
                        updateDraft({
                          ...draft,
                          rules: { ...draft.rules, [key]: event.target.checked },
                        })
                      }
                    />
                    {label}
                  </label>
                ))}
              </div>
              <div className={`assessment-editor-layout ${preview ? "is-preview" : ""}`}>
                <section className="assessment-canvas">
                  <div className="assessment-canvas-label">
                    <span>
                      {preview ? "PRÉVIA SEM SALVAMENTO DE RESPOSTAS" : "AVALIAÇÃO DIGITAL"}
                    </span>
                    <span>{draft.questions.length} questões</span>
                  </div>
                  <div className="assessment-paper-scroll">
                    <AssessmentPaper
                      key={`${draft.id}:${preview}`}
                      assessment={{
                        title: draft.title,
                        instructions: draft.instructions,
                        rules: draft.rules,
                        questions: publicQuestions(draft),
                      }}
                      selected={selected}
                      preview={preview}
                      onSelect={setSelected}
                      onAction={questionAction}
                    />
                    {!preview && (
                      <Button
                        className="mx-auto mt-4 flex"
                        type="button"
                        variant="outline"
                        disabled={draft.questions.length >= 60}
                        onClick={addQuestion}
                      >
                        Adicionar questão
                      </Button>
                    )}
                  </div>
                </section>
                {!preview && (
                  <aside className="assessment-settings">
                    <div className="assessment-settings-body">
                      {draft.questions[selected] ? (
                        <AssessmentQuestionEditor
                          question={draft.questions[selected]}
                          sources={draft.sources}
                          onChange={(question) =>
                            updateDraft({
                              ...draft,
                              questions: draft.questions.map((q, index) =>
                                index === selected ? question : q,
                              ),
                            })
                          }
                          canRegenerate={!dirty && draft.revision > 0}
                          onRegenerate={() => {
                            setAction("regenerate_question");
                            setQuestionId(draft.questions[selected]!.id);
                            setTab("Geração");
                          }}
                        />
                      ) : (
                        <p className="text-sm text-muted-foreground">
                          Adicione a primeira questão e revise suas fontes.
                        </p>
                      )}
                    </div>
                  </aside>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" onClick={() => void loadSources(false)}>
                  Atualizar fontes das aulas
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={dirty || !draft.revision}
                  onClick={() => {
                    setAction("append_questions");
                    setQuestionId(null);
                    setTab("Geração");
                  }}
                >
                  Adicionar questões com IA
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={dirty || !draft.revision}
                  onClick={() => {
                    setAction("create_review");
                    setQuestionId(null);
                    setTab("Geração");
                  }}
                >
                  Criar revisão com IA
                </Button>
              </div>
            </fieldset>
          </>
        ) : (
          <Panel>Selecione uma avaliação da biblioteca ou crie uma com as aulas oficiais.</Panel>
        ))}
      {tab === "Correção" && (
        <div className="space-y-4">
          <Panel title="Entregas da avaliação">
            {live ? (
              <TeacherAttemptList versionId={live.id} cycle={attemptCycle} onOpen={chooseAttempt} />
            ) : (
              <p className="text-sm text-muted-foreground">
                Abra uma avaliação publicada para listar suas tentativas.
              </p>
            )}
          </Panel>
          {attemptId && (
            <GradeReviewPanel
              key={`${accountId}:${attemptId}`}
              attemptId={attemptId}
              onJob={followJob}
              onReleased={() => {
                setAttemptCycle((value) => value + 1);
                refresh();
              }}
            />
          )}
        </div>
      )}
      <Panel title="Minhas avaliações salvas">
        <div className="space-y-4">
          <Button type="button" variant="outline" onClick={refresh}>
            Atualizar biblioteca
          </Button>
          {data?.drafts.map((summary) => (
            <div key={summary.id} className="rounded-lg border border-border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="min-w-0 break-words font-semibold">{summary.title}</p>
                <Tag tone={summary.state === "published" ? "live" : "muted"}>
                  {stateNames[summary.state]}
                </Tag>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                Atualizada em {new Date(summary.updatedAt).toLocaleString("pt-BR")}
              </p>
              <Button
                className="mt-3"
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => askOpen(summary.id)}
              >
                Abrir {summary.title}
              </Button>
            </div>
          ))}
          {data && !data.drafts.length && (
            <p className="text-sm text-muted-foreground">Nenhuma avaliação salva nesta página.</p>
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
                Avaliações anteriores
              </Button>
            )}
            {data?.nextCursor && (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setHistory((old) => [...old, cursor]);
                  setCursor(data.nextCursor!);
                }}
              >
                Próximas avaliações
              </Button>
            )}
          </div>
        </div>
      </Panel>
      {data && data.jobs.length > 0 && (
        <Panel title="Tarefas recentes">
          <ul className="space-y-3 text-sm">
            {data.jobs.map((item) => (
              <li key={item.job.id} className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  {item.job.operation.startsWith("analyze")
                    ? "Análise de tentativa"
                    : "Geração de avaliação"}{" "}
                  · {jobNames[item.job.status]}
                </span>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      autoOpenAt.current = openSerial.current;
                      setJobId(item.job.id);
                      navigate({ jobId: item.job.id });
                    }}
                  >
                    Acompanhar tarefa
                  </Button>
                  {item.draftId && (
                    <Button type="button" variant="outline" onClick={() => askOpen(item.draftId)}>
                      Abrir rascunho da tarefa
                    </Button>
                  )}
                  {item.attemptId && (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => chooseAttempt(item.attemptId!)}
                    >
                      Abrir correção da tarefa
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      <Dialog
        open={!!publishing}
        onOpenChange={(value) => {
          if (!value) setPublishing(null);
        }}
      >
        <DialogContent className="max-h-[90dvh] w-[calc(100%-24px)] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Publicar avaliação</DialogTitle>
            <DialogDescription>
              Revise os destinatários e a disponibilidade antes de confirmar.
            </DialogDescription>
          </DialogHeader>
          {publishing && (
            <AssessmentPublicationForm
              key={publishing.id}
              draft={publishing}
              onPublished={() => {
                const id = publishing.id;
                setPublishing(null);
                void loadDraft(id);
                refresh();
              }}
            />
          )}
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!pendingNavigation}
        onOpenChange={(value) => {
          if (!value) setPendingNavigation(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Alterações não salvas</DialogTitle>
            <DialogDescription>
              Salve o rascunho para manter suas alterações ou confirme que deseja descartá-las antes
              de abrir outra avaliação.
            </DialogDescription>
          </DialogHeader>
          <Button type="button" variant="outline" onClick={() => setPendingNavigation(null)}>
            Continuar editando
          </Button>
          <Button
            type="button"
            onClick={() => {
              const target = pendingNavigation?.id;
              setPendingNavigation(null);
              if (target) void loadDraft(target);
              else reset();
            }}
          >
            Descartar alterações e continuar
          </Button>
        </DialogContent>
      </Dialog>
    </div>
  );
}
