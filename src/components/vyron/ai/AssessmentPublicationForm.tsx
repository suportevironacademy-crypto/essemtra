import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { getCourseRosterFn } from "@/lib/academy/catalog.functions";
import { publishAssessmentFn } from "@/lib/assessments.functions";
import { audienceSchema } from "@/lib/assessments/contracts";
import type { AssessmentDraft, Audience, PublishedVersion } from "@/lib/assessments/contracts";
import type { CourseRosterPage } from "@/lib/academy/contracts";
import { useAcademyCatalog } from "@/hooks/useAcademyCatalog";
import { useAccount } from "../AuthProvider";
import { dateInput, Field, fieldClass, FormError } from "../academy/forms";
const iso = (value: string) =>
  Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : value;
export function AssessmentPublicationForm({
  draft,
  onPublished,
}: {
  draft: AssessmentDraft;
  onPublished: (version: PublishedVersion) => void;
}) {
  const { account } = useAccount(),
    accountId = account?.id,
    actor = useRef(accountId);
  actor.current = accountId;
  useEffect(() => {
    actor.current = accountId;
    return () => {
      actor.current = undefined;
    };
  }, [accountId]);
  const catalog = useAcademyCatalog({ courseId: draft.courseId, limit: 1 });
  const [kind, setKind] = useState<Audience["kind"]>("students"),
    [classId, setClassId] = useState(draft.classId ?? ""),
    [students, setStudents] = useState<string[]>([]);
  const [availableAt, setAvailableAt] = useState(() => dateInput(new Date().toISOString())),
    [dueAt, setDueAt] = useState(""),
    [releaseRule, setReleaseRule] = useState<Audience["releaseRule"]>("scheduled");
  const [cursor, setCursor] = useState<string | undefined>(),
    [history, setHistory] = useState<(string | undefined)[]>([]),
    [roster, setRoster] = useState<{ key: string; page: CourseRosterPage } | null>(null);
  const [error, setError] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(false);
  const key = `${accountId}:${draft.courseId}:${cursor}`;
  useEffect(() => {
    let active = true;
    setLoading(true);
    setRoster(null);
    void getCourseRosterFn({
      data: { courseId: draft.courseId, limit: 50, ...(cursor ? { cursor } : {}) },
    })
      .then((result) => {
        if (!active) return;
        if (result.ok) setRoster({ key, page: result.data });
        else setError(result.message);
      })
      .catch(() => {
        if (active) setError("Não foi possível consultar os destinatários.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [accountId, draft.courseId, cursor, key]);
  const activeForAudience = (userId: string) =>
    catalog.data?.enrollments.some(
      (row) =>
        row.studentUserId === userId &&
        row.status === "active" &&
        (!draft.classId || row.classId === draft.classId),
    );
  const submit = async () => {
    const audience = audienceSchema.safeParse({
      kind,
      classId: kind === "class" ? classId || null : null,
      studentIds: kind === "students" ? students : [],
      availableAt: iso(availableAt),
      dueAt: dueAt ? iso(dueAt) : null,
      releaseRule,
    });
    if (!audience.success) {
      setError("Selecione os destinatários e confira a disponibilidade e o prazo.");
      return;
    }
    setBusy(true);
    setError(null);
    const currentActor = accountId;
    try {
      const result = await publishAssessmentFn({
        data: { draftId: draft.id, expectedRevision: draft.revision, audience: audience.data },
      });
      if (actor.current !== currentActor) return;
      if (!result.ok) {
        setError(result.message);
        return;
      }
      toast.success("Avaliação publicada.");
      onPublished(result.data);
    } catch {
      if (actor.current === currentActor)
        setError(
          "Não foi possível confirmar a publicação. Recarregue a avaliação antes de tentar novamente.",
        );
    } finally {
      if (actor.current === currentActor) setBusy(false);
    }
  };
  return (
    <form
      noValidate
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <FormError error={error ?? catalog.error} />
      <fieldset disabled={busy} className="min-w-0 space-y-4">
        <p className="text-sm">
          {draft.title} · {draft.questions.length} questões · revisão {draft.revision}
        </p>
        <Field label="Destinatários">
          <select
            aria-label="Destinatários"
            className={fieldClass}
            value={kind}
            onChange={(event) => setKind(event.target.value as Audience["kind"])}
          >
            <option value="students">Contas matriculadas selecionadas</option>
            <option value="class">Turma inteira com matrícula ativa</option>
          </select>
        </Field>
        {kind === "class" ? (
          <Field label="Turma destinatária">
            <select
              aria-label="Turma destinatária"
              className={fieldClass}
              value={classId}
              onChange={(event) => setClassId(event.target.value)}
            >
              <option value="">Selecione uma turma</option>
              {catalog.data?.classes
                .filter((group) => !draft.classId || group.id === draft.classId)
                .map((group) => (
                  <option key={group.id} value={group.id}>
                    {group.title}
                  </option>
                ))}
            </select>
          </Field>
        ) : (
          <fieldset className="space-y-3">
            <legend className="text-sm font-semibold">
              Contas selecionadas: {students.length}
            </legend>
            {loading && <p role="status">Carregando destinatários…</p>}
            {roster?.key === key &&
              roster.page.people.map((person) => (
                <label key={person.userId} className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    aria-label={person.displayName}
                    checked={students.includes(person.userId)}
                    disabled={!activeForAudience(person.userId)}
                    onChange={(event) =>
                      setStudents((old) =>
                        event.target.checked
                          ? [...old, person.userId]
                          : old.filter((id) => id !== person.userId),
                      )
                    }
                  />
                  <span>
                    {person.displayName}
                    <span className="mt-1 block break-all text-xs text-muted-foreground">
                      {person.userId}
                      {!activeForAudience(person.userId)
                        ? " · matrícula sem acesso ativo para esta avaliação"
                        : ""}
                    </span>
                  </span>
                </label>
              ))}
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
                  Contas anteriores
                </Button>
              )}
              {roster?.page.nextCursor && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setHistory((old) => [...old, cursor]);
                    setCursor(roster.page.nextCursor!);
                  }}
                >
                  Próximas contas
                </Button>
              )}
            </div>
          </fieldset>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Disponível a partir de">
            <input
              className={fieldClass}
              type="datetime-local"
              value={availableAt}
              onChange={(event) => setAvailableAt(event.target.value)}
            />
          </Field>
          <Field label="Prazo de entrega (opcional)">
            <input
              className={fieldClass}
              type="datetime-local"
              value={dueAt}
              onChange={(event) => setDueAt(event.target.value)}
            />
          </Field>
        </div>
        <Field label="Regra de liberação">
          <select
            className={fieldClass}
            value={releaseRule}
            onChange={(event) => setReleaseRule(event.target.value as Audience["releaseRule"])}
          >
            <option value="scheduled">Pela disponibilidade cadastrada</option>
            <option value="lesson_completed">Após concluir as aulas</option>
            <option value="live_ended">Após encerrar as aulas ao vivo</option>
          </select>
        </Field>
        <p className="text-xs text-muted-foreground">
          A publicação preserva esta versão das questões, regras e destinatários. A liberação de
          notas continua uma ação separada do professor.
        </p>
        <Button type="submit">{busy ? "Publicando…" : "Confirmar publicação"}</Button>
      </fieldset>
    </form>
  );
}
