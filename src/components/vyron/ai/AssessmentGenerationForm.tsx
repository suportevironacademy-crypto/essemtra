import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useAcademyCatalog } from "@/hooks/useAcademyCatalog";
import { requestAssessmentGenerationFn } from "@/lib/assessments.functions";
import { generationRequestSchema } from "@/lib/assessments/contracts";
import type { AssessmentDraft, GenerationRequest, QuestionKind } from "@/lib/assessments/contracts";
import type { AiJob, AiScope } from "@/lib/ai/contracts";
import { useAccount } from "../AuthProvider";
import { Field, fieldClass, FormError } from "../academy/forms";

export const questionKindLabels: Record<QuestionKind, string> = {
  multiple_choice: "Múltipla escolha",
  true_false: "Verdadeiro ou falso",
  short_answer: "Resposta curta",
  essay: "Discursiva",
};
export const defaultAssessmentRules = {
  maxScore: 10,
  durationMinutes: 30,
  attempts: 1,
  allowConsultation: false,
  reviewAnswers: true,
  showExplanations: true,
};
type Props = {
  draft?: AssessmentDraft | null;
  initialScope?: AiScope;
  initialKind?: "exam" | "exercise";
  action?: GenerationRequest["action"];
  questionId?: string | null;
  onJob: (job: AiJob) => void;
  onScopeChange?: (scope: AiScope) => void;
};
export function AssessmentGenerationForm({
  draft = null,
  initialScope,
  initialKind = "exam",
  action = "generate",
  questionId = null,
  onJob,
  onScopeChange,
}: Props) {
  const { account } = useAccount();
  const accountId = account?.id,
    actor = useRef(accountId);
  actor.current = accountId;
  useEffect(() => {
    actor.current = accountId;
    return () => {
      actor.current = undefined;
    };
  }, [accountId]);
  const fixed = action !== "generate" && draft !== null;
  const [courseId, setCourseId] = useState(initialScope?.courseId ?? ""),
    [moduleId, setModuleId] = useState(""),
    [classId, setClassId] = useState(initialScope?.classId ?? ""),
    [lessonIds, setLessonIds] = useState<string[]>(initialScope?.lessonIds ?? []);
  const [courseCursor, setCourseCursor] = useState<string | undefined>(),
    [courseHistory, setCourseHistory] = useState<(string | undefined)[]>([]);
  const listing = useAcademyCatalog({
    limit: 20,
    ...(courseCursor ? { cursor: courseCursor } : {}),
  });
  const selectedCourseId = fixed ? draft.courseId : courseId;
  const detail = useAcademyCatalog({
    courseId: selectedCourseId,
    limit: 1,
    enabled: !!selectedCourseId,
  });
  const [title, setTitle] = useState("Nova avaliação"),
    [kind, setKind] = useState<"exam" | "exercise">(initialKind),
    [count, setCount] = useState(5),
    [difficulty, setDifficulty] = useState<GenerationRequest["difficulty"]>("medium");
  const [rules, setRules] = useState({ ...defaultAssessmentRules }),
    [distribution, setDistribution] = useState<GenerationRequest["distribution"]>([
      { kind: "multiple_choice", count: 5, points: 1, lessonId: null, topic: null },
    ]);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null);
  const requestKey = useRef<{ signature: string; key: string } | null>(null);
  const scope: AiScope = fixed
    ? {
        courseId: draft.courseId,
        ...(draft.classId ? { classId: draft.classId } : {}),
        lessonIds: draft.lessonIds,
      }
    : { ...(courseId ? { courseId } : {}), ...(classId ? { classId } : {}), lessonIds };
  const selectedKey = scope.lessonIds.join(","),
    scopeClass = scope.classId,
    scopeCourse = scope.courseId;
  useEffect(() => {
    onScopeChange?.({
      ...(scopeCourse ? { courseId: scopeCourse } : {}),
      ...(scopeClass ? { classId: scopeClass } : {}),
      lessonIds: selectedKey ? selectedKey.split(",") : [],
    });
  }, [onScopeChange, scopeCourse, scopeClass, selectedKey]);
  useEffect(() => {
    if (!draft || action === "generate") return;
    setTitle(draft.title);
    setKind(action === "create_review" ? "exercise" : draft.kind);
    setRules({ ...draft.rules });
    if (action === "regenerate_question") {
      const question = draft.questions.find((q) => q.id === questionId);
      if (question) {
        setCount(1);
        setDifficulty(question.difficulty);
        setDistribution([
          {
            kind: question.kind,
            count: 1,
            points: question.points,
            topic: question.topic,
            lessonId:
              draft.sources.find((s) => question.sourceIds.includes(s.id))?.lessonId ??
              draft.lessonIds[0] ??
              null,
          },
        ]);
      }
    }
  }, [draft, action, questionId]);
  const rows =
    detail.data?.lessons.filter(
      (lesson) =>
        (!moduleId || lesson.moduleId === moduleId) &&
        (!classId || !lesson.classId || lesson.classId === classId),
    ) ?? [];
  const editDistribution = (
    index: number,
    patch: Partial<GenerationRequest["distribution"][number]>,
  ) => setDistribution((old) => old.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  const submit = async () => {
    setError(null);
    const raw = {
      scope,
      action,
      draftId: fixed ? draft.id : null,
      expectedDraftRevision: fixed ? draft.revision : null,
      questionId: action === "regenerate_question" ? questionId : null,
      title,
      kind,
      count,
      difficulty,
      rules,
      distribution,
    };
    const signature = JSON.stringify(raw);
    if (requestKey.current?.signature !== signature)
      requestKey.current = { signature, key: crypto.randomUUID() };
    const parsed = generationRequestSchema.safeParse({
      ...raw,
      idempotencyKey: requestKey.current.key,
    });
    if (!parsed.success) {
      setError("Confira as aulas, a quantidade, a distribuição e as regras da avaliação.");
      return;
    }
    const currentActor = accountId;
    setBusy(true);
    try {
      const result = await requestAssessmentGenerationFn({ data: parsed.data });
      if (actor.current !== currentActor) return;
      if (!result.ok) {
        setError(result.message);
        return;
      }
      requestKey.current = null;
      onJob(result.data);
    } catch {
      if (actor.current === currentActor)
        setError(
          "Não foi possível confirmar a solicitação. Tente novamente para recuperar a mesma tarefa.",
        );
    } finally {
      if (actor.current === currentActor) setBusy(false);
    }
  };
  return (
    <form
      className="space-y-4"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <FormError error={error ?? listing.error ?? detail.error} />
      <fieldset disabled={busy} className="min-w-0 space-y-4">
        {fixed ? (
          <p className="text-sm">
            Aulas e turma da avaliação salva · revisão {draft.revision}.{" "}
            {draft.state === "published"
              ? "O resultado será um novo rascunho para revisão."
              : "A geração preserva edições confirmadas em outra sessão."}
          </p>
        ) : (
          <>
            <Field label="Curso">
              <select
                aria-label="Curso"
                className={fieldClass}
                value={courseId}
                onChange={(event) => {
                  setCourseId(event.target.value);
                  setModuleId("");
                  setClassId("");
                  setLessonIds([]);
                }}
              >
                <option value="">Selecione um curso</option>
                {listing.data?.courses.map((course) => (
                  <option key={course.id} value={course.id}>
                    {course.title}
                  </option>
                ))}
              </select>
            </Field>
            <div className="flex flex-wrap gap-2">
              {courseHistory.length > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setCourseCursor(courseHistory.at(-1));
                    setCourseHistory((old) => old.slice(0, -1));
                  }}
                >
                  Cursos anteriores
                </Button>
              )}
              {listing.data?.nextCursor && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setCourseHistory((old) => [...old, courseCursor]);
                    setCourseCursor(listing.data!.nextCursor!);
                  }}
                >
                  Próximos cursos
                </Button>
              )}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Módulo">
                <select
                  aria-label="Módulo"
                  className={fieldClass}
                  value={moduleId}
                  disabled={!courseId}
                  onChange={(event) => setModuleId(event.target.value)}
                >
                  <option value="">Todos os módulos</option>
                  {detail.data?.modules.map((module) => (
                    <option key={module.id} value={module.id}>
                      {module.title}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Turma">
                <select
                  aria-label="Turma"
                  className={fieldClass}
                  value={classId}
                  onChange={(event) => {
                    setClassId(event.target.value);
                    setLessonIds([]);
                  }}
                >
                  <option value="">Conteúdo comum do curso</option>
                  {detail.data?.classes.map((group) => (
                    <option key={group.id} value={group.id}>
                      {group.title}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <fieldset className="space-y-2">
              <legend className="mb-2 text-sm font-semibold">Aulas selecionadas</legend>
              {rows.map((lesson) => (
                <label key={lesson.id} className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={lessonIds.includes(lesson.id)}
                    onChange={(event) =>
                      setLessonIds((old) =>
                        event.target.checked
                          ? [...old, lesson.id]
                          : old.filter((id) => id !== lesson.id),
                      )
                    }
                  />
                  <span>{lesson.title}</span>
                </label>
              ))}
              {courseId && !rows.length && (
                <p className="text-sm text-muted-foreground">
                  Nenhuma aula disponível neste módulo.
                </p>
              )}
            </fieldset>
          </>
        )}
        <Field label="Título da avaliação">
          <input
            className={fieldClass}
            value={title}
            maxLength={300}
            onChange={(event) => setTitle(event.target.value)}
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Categoria">
            <select
              className={fieldClass}
              value={kind}
              onChange={(event) => {
                const next = event.target.value as "exam" | "exercise";
                setKind(next);
                if (next === "exam") setRules((old) => ({ ...old, maxScore: 10 }));
              }}
            >
              <option value="exam">Prova</option>
              <option value="exercise">Exercício</option>
            </select>
          </Field>
          <Field label="Quantidade de questões">
            <input
              className={fieldClass}
              type="number"
              min={1}
              max={60}
              value={count}
              disabled={action === "regenerate_question"}
              onChange={(event) => {
                const value = Number(event.target.value);
                setCount(value);
                if (distribution.length === 1) editDistribution(0, { count: value });
              }}
            />
          </Field>
          <Field label="Dificuldade">
            <select
              className={fieldClass}
              value={difficulty}
              onChange={(event) =>
                setDifficulty(event.target.value as GenerationRequest["difficulty"])
              }
            >
              <option value="easy">Básica</option>
              <option value="medium">Intermediária</option>
              <option value="hard">Avançada</option>
            </select>
          </Field>
        </div>
        <fieldset className="space-y-3">
          <legend className="text-sm font-semibold">Distribuição das questões</legend>
          {distribution.map((row, index) => (
            <div
              key={index}
              className="grid gap-2 rounded-lg border border-border p-3 sm:grid-cols-2"
            >
              <Field label={`Tipo da distribuição ${index + 1}`}>
                <select
                  aria-label={`Tipo da distribuição ${index + 1}`}
                  className={fieldClass}
                  value={row.kind}
                  onChange={(event) =>
                    editDistribution(index, { kind: event.target.value as QuestionKind })
                  }
                >
                  {Object.entries(questionKindLabels).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={`Aula da distribuição ${index + 1}`}>
                <select
                  className={fieldClass}
                  value={row.lessonId ?? ""}
                  onChange={(event) =>
                    editDistribution(index, { lessonId: event.target.value || null })
                  }
                >
                  <option value="">Entre as aulas selecionadas</option>
                  {detail.data?.lessons
                    .filter((lesson) => scope.lessonIds.includes(lesson.id))
                    .map((lesson) => (
                      <option key={lesson.id} value={lesson.id}>
                        {lesson.title}
                      </option>
                    ))}
                </select>
              </Field>
              <Field label={`Quantidade da distribuição ${index + 1}`}>
                <input
                  className={fieldClass}
                  type="number"
                  min={1}
                  max={60}
                  value={row.count}
                  onChange={(event) =>
                    editDistribution(index, { count: Number(event.target.value) })
                  }
                />
              </Field>
              <Field label={`Pontos da distribuição ${index + 1}`}>
                <input
                  className={fieldClass}
                  type="number"
                  min={0.01}
                  step="any"
                  value={row.points}
                  onChange={(event) =>
                    editDistribution(index, { points: Number(event.target.value) })
                  }
                />
              </Field>
              <Field label={`Assunto da distribuição ${index + 1}`}>
                <input
                  className={fieldClass}
                  value={row.topic ?? ""}
                  maxLength={300}
                  onChange={(event) =>
                    editDistribution(index, { topic: event.target.value || null })
                  }
                />
              </Field>
              {distribution.length > 1 && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setDistribution((old) => old.filter((_, i) => i !== index))}
                >
                  Remover distribuição {index + 1}
                </Button>
              )}
            </div>
          ))}
          {action !== "regenerate_question" && (
            <Button
              type="button"
              variant="outline"
              onClick={() =>
                setDistribution((old) => [
                  ...old,
                  { kind: "multiple_choice", count: 1, points: 1, lessonId: null, topic: null },
                ])
              }
            >
              Adicionar distribuição
            </Button>
          )}
        </fieldset>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Duração em minutos">
            <input
              className={fieldClass}
              type="number"
              min={1}
              max={240}
              value={rules.durationMinutes}
              onChange={(event) =>
                setRules((old) => ({ ...old, durationMinutes: Number(event.target.value) }))
              }
            />
          </Field>
          <Field label="Tentativas permitidas">
            <input
              className={fieldClass}
              type="number"
              min={1}
              max={100}
              value={rules.attempts}
              onChange={(event) =>
                setRules((old) => ({ ...old, attempts: Number(event.target.value) }))
              }
            />
          </Field>
          <Field label="Nota máxima">
            <input
              className={fieldClass}
              type="number"
              min={0.01}
              step="any"
              value={rules.maxScore}
              disabled={kind === "exam"}
              onChange={(event) =>
                setRules((old) => ({ ...old, maxScore: Number(event.target.value) }))
              }
            />
          </Field>
        </div>
        <div className="grid gap-2 text-sm">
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
                checked={rules[key]}
                onChange={(event) => setRules((old) => ({ ...old, [key]: event.target.checked }))}
              />
              {label}
            </label>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          A IA cria um rascunho com fontes oficiais. Revise todas as questões antes de publicar.
        </p>
        <Button type="submit">{busy ? "Solicitando…" : "Gerar rascunho com IA"}</Button>
      </fieldset>
    </form>
  );
}
