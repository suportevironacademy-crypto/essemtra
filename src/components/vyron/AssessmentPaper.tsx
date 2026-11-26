import { useState } from "react";
import { ArrowDown, ArrowUp, Copy, Pencil, Trash2, Clock3, Trophy, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { PublicQuestion } from "@/lib/assessments/public-view";
import type { AssessmentDraft } from "@/lib/assessments/contracts";
import { Bar } from "./ui";
type Paper = Pick<AssessmentDraft, "title" | "instructions" | "rules"> & {
  questions: PublicQuestion[];
};
export function AssessmentPaper({
  assessment,
  selected,
  preview = false,
  onSelect,
  onAction,
  responses,
  onRespond,
  disabled = false,
}: {
  assessment: Paper;
  selected?: number;
  preview?: boolean;
  onSelect?: (index: number) => void;
  onAction?: (index: number, action: "up" | "down" | "copy" | "delete") => void;
  responses?: Record<string, string>;
  onRespond?: (questionId: string, value: string) => void;
  disabled?: boolean;
}) {
  const [local, setLocal] = useState<Record<string, string>>({});
  const values = responses ?? local,
    answered = assessment.questions.filter((q) => values[q.id]?.trim()).length;
  const editing = !!onSelect && !preview;
  const position = assessment.questions.length
    ? Math.min((selected ?? 0) + 1, assessment.questions.length)
    : 0;
  const progress = editing
    ? Math.round((position / Math.max(1, assessment.questions.length)) * 100)
    : Math.round((answered / Math.max(1, assessment.questions.length)) * 100);
  const respond = (id: string, value: string) => {
    if (onRespond) onRespond(id, value);
    else setLocal((old) => ({ ...old, [id]: value }));
  };
  return (
    <article className="assessment-digital" aria-label="Avaliação digital">
      <div className="student-assessment-heading">
        <div className="min-w-0">
          <h2 className="text-xl font-bold">{assessment.title}</h2>
          <div className="mt-5 flex justify-between text-xs">
            <span>
              {editing
                ? `Questão ${position} de ${assessment.questions.length}`
                : `${answered} de ${assessment.questions.length} respondidas`}
            </span>
            <span>{progress}%</span>
          </div>
          <div className="mt-2">
            <Bar v={progress} />
          </div>
        </div>
        <aside className="student-assessment-stats">
          <div>
            <Clock3 className="text-primary" />
            <span>
              Duração
              <strong className="text-primary">{assessment.rules.durationMinutes} min</strong>
            </span>
          </div>
          <div>
            <Trophy />
            <span>
              Nota máxima<strong>{assessment.rules.maxScore}</strong>
            </span>
          </div>
          <div>
            <FileText />
            <span>
              Questões<strong>{assessment.questions.length}</strong>
            </span>
          </div>
        </aside>
      </div>
      {assessment.instructions && (
        <p className="mb-5 whitespace-pre-wrap text-sm text-muted-foreground">
          {assessment.instructions}
        </p>
      )}
      <ol className="grid gap-4">
        {assessment.questions.map((question, index) => (
          <li
            key={question.id}
            className={`student-question assessment-digital-question ${editing && selected === index ? "is-editing" : ""}`}
          >
            <div className="flex items-start gap-3">
              <span className="student-question-number">{index + 1}</span>
              {editing ? (
                <Button
                  variant="ghost"
                  type="button"
                  onClick={() => onSelect?.(index)}
                  className="assessment-digital-select"
                >
                  <span>{question.q || "Nova questão"}</span>
                  <Pencil className="h-4 w-4 shrink-0 text-muted-foreground" />
                </Button>
              ) : (
                <h3 className="min-w-0 flex-1 whitespace-pre-wrap text-sm font-semibold leading-relaxed">
                  {question.q}
                </h3>
              )}
              <span className="shrink-0 text-xs text-muted-foreground">{question.points} pts</span>
            </div>
            {question.kind === "multiple_choice" || question.kind === "true_false" ? (
              <div
                className={`mt-4 grid gap-2 ${question.options.length === 2 ? "sm:grid-cols-2" : ""}`}
              >
                {question.options.map((option, i) => (
                  <label
                    key={i}
                    className={`student-answer ${values[question.id] === option && option ? "is-selected" : ""}`}
                  >
                    <input
                      type="radio"
                      name={`question-${question.id}`}
                      aria-label={`Questão ${index + 1}: ${option || `Alternativa ${i + 1}`}`}
                      checked={!!option && values[question.id] === option}
                      disabled={editing || disabled || !option}
                      onChange={() => respond(question.id, option)}
                    />
                    <span>
                      {question.options.length > 2 ? `${String.fromCharCode(65 + i)}) ` : ""}
                      {option || `Alternativa ${i + 1}`}
                    </span>
                  </label>
                ))}
              </div>
            ) : question.kind === "short_answer" ? (
              <input
                className="assessment-input mt-4"
                aria-label={`Resposta da questão ${index + 1}`}
                disabled={editing || disabled}
                maxLength={20000}
                value={values[question.id] ?? ""}
                onChange={(event) => respond(question.id, event.target.value)}
              />
            ) : (
              <textarea
                rows={4}
                className="assessment-input mt-4"
                aria-label={`Resposta da questão ${index + 1}`}
                disabled={editing || disabled}
                maxLength={20000}
                value={values[question.id] ?? ""}
                onChange={(event) => respond(question.id, event.target.value)}
              />
            )}
            {!editing && !disabled && values[question.id] && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => respond(question.id, "")}
              >
                Limpar resposta da questão {index + 1}
              </Button>
            )}
            {editing && selected === index && (
              <div className="assessment-digital-tools">
                {(
                  [
                    {
                      icon: ArrowUp,
                      action: "up",
                      label: "Mover para cima",
                      disabled: index === 0,
                    },
                    {
                      icon: ArrowDown,
                      action: "down",
                      label: "Mover para baixo",
                      disabled: index === assessment.questions.length - 1,
                    },
                    {
                      icon: Copy,
                      action: "copy",
                      label: "Duplicar questão",
                      disabled: assessment.questions.length >= 60,
                    },
                    { icon: Trash2, action: "delete", label: "Excluir questão", disabled: false },
                  ] as const
                ).map(({ icon: Icon, action, label, disabled: blocked }) => (
                  <Button
                    key={action}
                    type="button"
                    variant="ghost"
                    size="icon"
                    title={label}
                    aria-label={label}
                    disabled={blocked}
                    onClick={() => onAction?.(index, action)}
                  >
                    <Icon className="h-4 w-4" />
                  </Button>
                ))}
              </div>
            )}
          </li>
        ))}
      </ol>
    </article>
  );
}
