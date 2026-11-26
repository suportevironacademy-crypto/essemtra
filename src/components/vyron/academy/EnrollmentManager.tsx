import { useEffect, useState } from "react";
import { Panel, Table } from "../ui";
import { Button } from "@/components/ui/button";
import { getAcademyPeopleFn } from "@/lib/academy/catalog.functions";
import type { AcademyPerson, CatalogPage, Enrollment } from "@/lib/academy/contracts";
import { dateInput, Field, fieldClass, FormError, optionalDate, useCatalogSave } from "./forms";

export function EnrollmentManager({
  courseId,
  catalog,
  onSaved,
}: {
  courseId: string;
  catalog: CatalogPage;
  onSaved: () => void;
}) {
  const emptyEnrollment = (): Enrollment => ({
    id: crypto.randomUUID(),
    studentUserId: "",
    courseId,
    classId: null,
    planId: null,
    status: "active",
    startsAt: null,
    endsAt: null,
    revision: 1,
  });
  const [students, setStudents] = useState<AcademyPerson[]>([]),
    [teachers, setTeachers] = useState<AcademyPerson[]>([]),
    [peopleError, setPeopleError] = useState<string | null>(null);
  const [draft, setDraft] = useState(emptyEnrollment),
    [editing, setEditing] = useState(false),
    [teacherId, setTeacherId] = useState(""),
    [classId, setClassId] = useState(""),
    [assignmentActive, setAssignmentActive] = useState(true),
    [classTitle, setClassTitle] = useState("");
  const { save, busy, error, setError } = useCatalogSave();
  const groups = catalog.classes.filter((row) => row.courseId === courseId);
  useEffect(() => {
    let active = true;
    void Promise.allSettled([
      getAcademyPeopleFn({ data: { role: "aluno" } }),
      getAcademyPeopleFn({ data: { role: "professor" } }),
    ]).then((results) => {
      if (!active) return;
      const [a, b] = results;
      if (a.status === "fulfilled" && a.value.ok) setStudents(a.value.data);
      if (b.status === "fulfilled" && b.value.ok) setTeachers(b.value.data);
      if (results.some((result) => result.status === "rejected" || !result.value.ok))
        setPeopleError("Não foi possível carregar as contas. Recarregue a página.");
    });
    return () => {
      active = false;
    };
  }, []);
  const chooseStudent = (userId: string) => {
    const existing = catalog.enrollments.find(
      (row) =>
        row.courseId === courseId && row.studentUserId === userId && row.classId === draft.classId,
    );
    setDraft(existing ?? { ...emptyEnrollment(), studentUserId: userId, classId: draft.classId });
    setEditing(!!existing);
  };
  const selectClass = (value: string) => {
    const selected = value || null;
    const existing = catalog.enrollments.find(
      (row) =>
        row.courseId === courseId &&
        row.studentUserId === draft.studentUserId &&
        row.classId === selected,
    );
    setDraft(
      existing ?? { ...emptyEnrollment(), studentUserId: draft.studentUserId, classId: selected },
    );
    setEditing(!!existing);
  };
  const saveAssignment = async () => {
    const group = classId || null;
    const existing = catalog.assignments.find(
      (row) =>
        row.teacherUserId === teacherId && row.courseId === courseId && row.classId === group,
    );
    const result = await save(
      {
        entity: "assignment",
        expectedRevision: existing?.revision ?? 0,
        record: {
          id: existing?.id ?? crypto.randomUUID(),
          courseId,
          classId: group,
          teacherUserId: teacherId,
          active: assignmentActive,
          revision: existing?.revision ?? 1,
        },
      },
      "Atribuição de professor salva.",
    );
    if (result) onSaved();
  };
  const saveEnrollment = async () => {
    const result = await save(
      { entity: "enrollment", record: draft, expectedRevision: editing ? draft.revision : 0 },
      "Matrícula salva.",
    );
    if (result) {
      setDraft(emptyEnrollment());
      setEditing(false);
      onSaved();
    }
  };
  return (
    <div className="space-y-4">
      <FormError error={peopleError ?? error} />
      <Panel title="Turmas do curso">
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void (async () => {
              const result = await save(
                {
                  entity: "class",
                  expectedRevision: 0,
                  record: {
                    id: crypto.randomUUID(),
                    courseId,
                    title: classTitle,
                    status: "active",
                    revision: 1,
                  },
                },
                "Turma cadastrada.",
              );
              if (result) {
                setClassTitle("");
                onSaved();
              }
            })();
          }}
        >
          <div className="min-w-0 flex-1">
            <Field label="Nome da nova turma">
              <input
                className={fieldClass}
                value={classTitle}
                onChange={(event) => setClassTitle(event.target.value)}
              />
            </Field>
          </div>
          <Button type="submit" disabled={busy}>
            Cadastrar turma
          </Button>
        </form>
        {groups.length > 0 && (
          <p className="mt-3 text-sm text-muted-foreground">
            {groups.map((group) => group.title).join(" · ")}
          </p>
        )}
      </Panel>
      <Panel title="Professores atribuídos">
        <form
          noValidate
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault();
            void saveAssignment();
          }}
        >
          <Field label="Professor responsável">
            <select
              className={fieldClass}
              value={teacherId}
              onChange={(event) => setTeacherId(event.target.value)}
            >
              <option value="">Selecione uma conta de professor</option>
              {teachers.map((person) => (
                <option key={person.userId} value={person.userId}>
                  {person.displayName} · {person.userId}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Abrangência da atribuição">
            <select
              className={fieldClass}
              value={classId}
              onChange={(event) => setClassId(event.target.value)}
            >
              <option value="">Curso inteiro</option>
              {groups.map((group) => (
                <option key={group.id} value={group.id}>
                  {group.title}
                </option>
              ))}
            </select>
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={assignmentActive}
              onChange={(event) => setAssignmentActive(event.target.checked)}
            />
            Atribuição ativa
          </label>
          <Button type="submit" disabled={busy}>
            Salvar atribuição
          </Button>
        </form>
        {catalog.assignments.filter((row) => row.courseId === courseId).length > 0 && (
          <ul className="mt-4 space-y-2 text-sm">
            {catalog.assignments
              .filter((row) => row.courseId === courseId)
              .map((row) => (
                <li key={row.id} className="break-words">
                  {teachers.find((person) => person.userId === row.teacherUserId)?.displayName ??
                    row.teacherUserId}{" "}
                  · {groups.find((group) => group.id === row.classId)?.title ?? "Curso inteiro"} ·{" "}
                  {row.active ? "Ativa" : "Inativa"}
                </li>
              ))}
          </ul>
        )}
      </Panel>
      <Panel title={editing ? "Editar matrícula" : "Vincular aluno ao curso"}>
        <form
          noValidate
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            setError(null);
            void saveEnrollment();
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Aluno">
              <select
                className={fieldClass}
                value={draft.studentUserId}
                onChange={(event) => chooseStudent(event.target.value)}
              >
                <option value="">Selecione uma conta de aluno</option>
                {students.map((person) => (
                  <option key={person.userId} value={person.userId}>
                    {person.displayName} · {person.userId}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Turma da matrícula">
              <select
                className={fieldClass}
                value={draft.classId ?? ""}
                onChange={(event) => selectClass(event.target.value)}
              >
                <option value="">Sem turma específica</option>
                {groups.map((group) => (
                  <option key={group.id} value={group.id}>
                    {group.title}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Plano da matrícula">
              <select
                className={fieldClass}
                value={draft.planId ?? ""}
                onChange={(event) =>
                  setDraft((old) => ({ ...old, planId: event.target.value || null }))
                }
              >
                <option value="">Sem plano vinculado</option>
                {catalog.plans
                  .filter((plan) => plan.active || plan.id === draft.planId)
                  .map((plan) => (
                    <option key={plan.id} value={plan.id}>
                      {plan.title}
                      {plan.priceCents === null ? " · preço não informado" : ""}
                    </option>
                  ))}
              </select>
            </Field>
            <Field label="Estado da matrícula">
              <select
                className={fieldClass}
                value={draft.status}
                onChange={(event) =>
                  setDraft((old) => ({
                    ...old,
                    status: event.target.value as Enrollment["status"],
                  }))
                }
              >
                <option value="active">Ativa</option>
                <option value="suspended">Suspensa</option>
                <option value="ended">Encerrada</option>
              </select>
            </Field>
            <Field label="Início do vínculo">
              <input
                className={fieldClass}
                type="datetime-local"
                value={dateInput(draft.startsAt)}
                onChange={(event) =>
                  setDraft((old) => ({ ...old, startsAt: optionalDate(event.target.value) }))
                }
              />
            </Field>
            <Field label="Fim do vínculo">
              <input
                className={fieldClass}
                type="datetime-local"
                value={dateInput(draft.endsAt)}
                onChange={(event) =>
                  setDraft((old) => ({ ...old, endsAt: optionalDate(event.target.value) }))
                }
              />
            </Field>
          </div>
          <p className="text-xs text-muted-foreground">
            Uma matrícula ativa dá acesso às aulas publicadas. Suspender ou encerrar impede novas
            leituras e conclusões.
          </p>
          <Button type="submit" disabled={busy}>
            Salvar matrícula
          </Button>
        </form>
      </Panel>
      {catalog.enrollments.filter((row) => row.courseId === courseId).length > 0 && (
        <Table
          head={["Aluno", "Turma", "Estado", "Ação"]}
          rows={catalog.enrollments
            .filter((row) => row.courseId === courseId)
            .map((row) => [
              students.find((person) => person.userId === row.studentUserId)?.displayName ??
                row.studentUserId,
              groups.find((group) => group.id === row.classId)?.title ?? "Sem turma específica",
              row.status === "active"
                ? "Ativa"
                : row.status === "suspended"
                  ? "Suspensa"
                  : "Encerrada",
              <Button
                key="edit"
                type="button"
                variant="outline"
                onClick={() => {
                  setDraft(row);
                  setEditing(true);
                  setError(null);
                }}
              >
                Editar matrícula
              </Button>,
            ])}
        />
      )}
    </div>
  );
}
