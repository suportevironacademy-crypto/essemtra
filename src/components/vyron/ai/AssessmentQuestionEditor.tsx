import { Button } from "@/components/ui/button";
import type { GenerationSource } from "@/lib/academy/contracts";
import type { QuestionDraft, QuestionKind } from "@/lib/assessments/contracts";
import { Field, fieldClass } from "../academy/forms";
import { questionKindLabels } from "./AssessmentGenerationForm";
export function AssessmentQuestionEditor({
  question,
  sources,
  onChange,
  onRegenerate,
  canRegenerate,
}: {
  question: QuestionDraft;
  sources: GenerationSource[];
  onChange: (question: QuestionDraft) => void;
  onRegenerate: () => void;
  canRegenerate: boolean;
}) {
  const update = (patch: Partial<QuestionDraft>) => onChange({ ...question, ...patch });
  const updateKey = (patch: Partial<QuestionDraft["answerKey"]>) =>
    update({ answerKey: { ...question.answerKey, ...patch } });
  const kind = (next: QuestionKind) =>
    update({
      kind: next,
      options:
        next === "true_false"
          ? ["Verdadeiro", "Falso"]
          : next === "multiple_choice"
            ? ["", ""]
            : [],
      answerKey: {
        ...question.answerKey,
        correctAnswer: null,
        acceptedAnswers: [],
        rubric: next === "essay" ? question.answerKey.rubric : "",
      },
    });
  return (
    <div className="space-y-4">
      <Field label="Formato da questão">
        <select
          aria-label="Formato da questão"
          className={fieldClass}
          value={question.kind}
          onChange={(event) => kind(event.target.value as QuestionKind)}
        >
          {Object.entries(questionKindLabels).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Enunciado">
        <textarea
          rows={5}
          className={fieldClass}
          value={question.q}
          maxLength={10000}
          onChange={(event) => update({ q: event.target.value })}
        />
      </Field>
      {question.options.length > 0 && (
        <>
          <fieldset className="space-y-3">
            <legend className="text-sm font-semibold">Alternativas textuais</legend>
            {question.options.map((option, index) => (
              <div key={index} className="flex items-end gap-2">
                <div className="min-w-0 flex-1">
                  <Field label={`Alternativa ${index + 1}`}>
                    <input
                      className={fieldClass}
                      value={option}
                      maxLength={2000}
                      disabled={question.kind === "true_false"}
                      onChange={(event) =>
                        update({
                          options: question.options.map((value, i) =>
                            i === index ? event.target.value : value,
                          ),
                          answerKey: {
                            ...question.answerKey,
                            correctAnswer:
                              question.answerKey.correctAnswer === option
                                ? event.target.value
                                : question.answerKey.correctAnswer,
                          },
                        })
                      }
                    />
                  </Field>
                </div>
                {question.kind === "multiple_choice" && question.options.length > 2 && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      update({
                        options: question.options.filter((_, i) => i !== index),
                        answerKey: {
                          ...question.answerKey,
                          correctAnswer:
                            question.answerKey.correctAnswer === option
                              ? null
                              : question.answerKey.correctAnswer,
                        },
                      })
                    }
                  >
                    Remover {index + 1}
                  </Button>
                )}
              </div>
            ))}
            {question.kind === "multiple_choice" && question.options.length < 8 && (
              <Button
                type="button"
                variant="outline"
                onClick={() => update({ options: [...question.options, ""] })}
              >
                Adicionar alternativa
              </Button>
            )}
          </fieldset>
          <Field label="Resposta correta">
            <select
              aria-label="Resposta correta"
              className={fieldClass}
              value={question.answerKey.correctAnswer ?? ""}
              onChange={(event) => updateKey({ correctAnswer: event.target.value || null })}
            >
              <option value="">Selecione a resposta correta</option>
              {question.options.filter(Boolean).map((option, index) => (
                <option key={index} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </Field>
        </>
      )}
      {question.kind === "short_answer" && (
        <>
          <Field label="Respostas aceitas (uma por linha)">
            <textarea
              className={fieldClass}
              rows={4}
              value={question.answerKey.acceptedAnswers.join("\n")}
              onChange={(event) => updateKey({ acceptedAnswers: event.target.value.split("\n") })}
            />
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={question.answerKey.caseSensitive}
              onChange={(event) => updateKey({ caseSensitive: event.target.checked })}
            />
            Diferenciar maiúsculas de minúsculas
          </label>
          <p className="text-xs text-muted-foreground">
            Acentos são preservados. Espaços e a representação Unicode são normalizados.
          </p>
        </>
      )}
      {question.kind === "essay" && (
        <Field label="Rubrica de correção">
          <textarea
            className={fieldClass}
            rows={5}
            value={question.answerKey.rubric}
            maxLength={20000}
            onChange={(event) => updateKey({ rubric: event.target.value })}
          />
        </Field>
      )}
      <Field label="Explicação da resposta">
        <textarea
          className={fieldClass}
          rows={4}
          value={question.answerKey.explanation}
          maxLength={20000}
          onChange={(event) => updateKey({ explanation: event.target.value })}
        />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Pontuação da questão">
          <input
            className={fieldClass}
            type="number"
            min={0.01}
            max={10000}
            step="any"
            value={question.points}
            onChange={(event) => update({ points: Number(event.target.value) })}
          />
        </Field>
        <Field label="Assunto da questão">
          <input
            className={fieldClass}
            value={question.topic}
            maxLength={300}
            onChange={(event) => update({ topic: event.target.value })}
          />
        </Field>
      </div>
      <Field label="Dificuldade da questão">
        <select
          className={fieldClass}
          value={question.difficulty}
          onChange={(event) =>
            update({ difficulty: event.target.value as QuestionDraft["difficulty"] })
          }
        >
          <option value="easy">Básica</option>
          <option value="medium">Intermediária</option>
          <option value="hard">Avançada</option>
        </select>
      </Field>
      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold">Fontes oficiais da questão</legend>
        {sources.map((source, index) => (
          <div key={source.id} className="rounded-lg border border-border p-3">
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                checked={question.sourceIds.includes(source.id)}
                onChange={(event) =>
                  update({
                    sourceIds: event.target.checked
                      ? [...question.sourceIds, source.id]
                      : question.sourceIds.filter((id) => id !== source.id),
                  })
                }
              />
              <span>
                Fonte {index + 1} · aula versão {source.lessonVersion}
                {source.page ? ` · página ${source.page}` : ""}
              </span>
            </label>
            <details className="mt-2 text-xs">
              <summary className="cursor-pointer text-muted-foreground">
                Conferir texto da fonte {index + 1}
              </summary>
              <p className="mt-2 whitespace-pre-wrap break-words">{source.text}</p>
            </details>
          </div>
        ))}
        {!sources.length && (
          <p className="text-sm text-muted-foreground">
            Carregue as fontes das aulas selecionadas antes de salvar.
          </p>
        )}
      </fieldset>
      <Button type="button" variant="outline" disabled={!canRegenerate} onClick={onRegenerate}>
        Regenerar questão
      </Button>
      {!canRegenerate && (
        <p className="text-xs text-muted-foreground">
          Salve as alterações antes de solicitar a regeneração.
        </p>
      )}
    </div>
  );
}
