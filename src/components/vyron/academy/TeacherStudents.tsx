import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { AppShell, Page } from "../AppShell";
import { useAccount } from "../AuthProvider";
import { PageHead, Panel, Stat, Table } from "../ui";
import { Button } from "@/components/ui/button";
import { useAcademyCatalog } from "@/hooks/useAcademyCatalog";
import { getCourseRosterFn } from "@/lib/academy/catalog.functions";
import type { CatalogPage, CourseRosterPage } from "@/lib/academy/contracts";
import { Field, fieldClass, FormError } from "./forms";

function teachingEnrollments(
  data: CatalogPage | null,
  actorId: string | undefined,
  admin: boolean,
) {
  return (
    data?.enrollments.filter(
      (enrollment) =>
        admin ||
        data.assignments.some(
          (assignment) =>
            assignment.active &&
            assignment.teacherUserId === actorId &&
            assignment.courseId === enrollment.courseId &&
            (assignment.classId === null || assignment.classId === enrollment.classId),
        ),
    ) ?? []
  );
}

export function TeacherStudents({
  studentId,
  initialCourseId,
}: {
  studentId?: string;
  initialCourseId?: string;
}) {
  const { account } = useAccount();
  const [courseId, setCourseId] = useState(initialCourseId ?? ""),
    [cursor, setCursor] = useState<string | undefined>(),
    [history, setHistory] = useState<(string | undefined)[]>([]),
    [cycle, setCycle] = useState(0);
  const [courseCursor, setCourseCursor] = useState<string | undefined>(),
    [courseHistory, setCourseHistory] = useState<(string | undefined)[]>([]);
  const listing = useAcademyCatalog({
      limit: 20,
      ...(courseCursor ? { cursor: courseCursor } : {}),
    }),
    detail = useAcademyCatalog({
      ...(courseId ? { courseId } : {}),
      limit: 1,
      enabled: !!courseId,
    });
  const [roster, setRoster] = useState<{ key: string; data: CourseRosterPage } | null>(null),
    [loading, setLoading] = useState(false),
    [error, setError] = useState<string | null>(null);
  const key = `${account?.id}:${courseId}:${studentId}:${cursor}`;
  useEffect(() => {
    if (!courseId && listing.data?.courses[0]) setCourseId(listing.data.courses[0].id);
  }, [courseId, listing.data]);
  useEffect(() => {
    if (initialCourseId) {
      setCourseId(initialCourseId);
      setCursor(undefined);
      setHistory([]);
    }
  }, [initialCourseId]);
  useEffect(() => {
    let active = true;
    setRoster(null);
    setError(null);
    if (!courseId) return;
    setLoading(true);
    void getCourseRosterFn({
      data: {
        courseId,
        limit: 50,
        ...(studentId ? { studentId } : {}),
        ...(cursor ? { cursor } : {}),
      },
    })
      .then((result) => {
        if (!active) return;
        if (result.ok) setRoster({ key, data: result.data });
        else setError(result.message);
      })
      .catch(() => {
        if (active) setError("Não foi possível carregar os alunos deste curso.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [key, courseId, studentId, cursor, cycle]);
  const people = roster?.key === key ? roster.data.people : [];
  const person = studentId ? people.find((row) => row.userId === studentId) : null;
  const data = detail.data;
  const enrollments = teachingEnrollments(
    data,
    account?.id,
    !!account?.roles.includes("admin"),
  ).filter((row) => !studentId || row.studentUserId === studentId);
  const lessons =
    data?.lessons.filter(
      (lesson) =>
        lesson.status === "published" &&
        (lesson.classId === null || enrollments.some((row) => row.classId === lesson.classId)),
    ) ?? [];
  const completions = lessons.filter((lesson) =>
    data?.progress.some(
      (row) =>
        row.userId === studentId &&
        row.lessonId === lesson.id &&
        row.version === lesson.version &&
        row.completedAt,
    ),
  );
  return (
    <AppShell role="professor">
      <Page>
        <div className="space-y-4">
          <PageHead
            title={
              studentId ? (person?.displayName ?? "Perfil do aluno") : "Alunos das minhas turmas"
            }
            sub="Alunos vinculados aos cursos e turmas atribuídos à sua conta."
          >
            <Button
              variant="outline"
              onClick={() => {
                setCycle((value) => value + 1);
                listing.refresh();
                detail.refresh();
              }}
            >
              Atualizar alunos
            </Button>
          </PageHead>
          <FormError error={error ?? listing.error ?? detail.error} />
          <Field label="Curso da turma">
            <select
              className={fieldClass}
              value={courseId}
              onChange={(event) => {
                setCourseId(event.target.value);
                setCursor(undefined);
                setHistory([]);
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
          {loading && <p role="status">Carregando alunos…</p>}
          <div className="flex gap-2">
            {courseHistory.length > 0 && (
              <Button
                variant="outline"
                onClick={() => {
                  setCourseCursor(courseHistory.at(-1));
                  setCourseHistory((old) => old.slice(0, -1));
                  setCourseId("");
                  setCursor(undefined);
                  setHistory([]);
                }}
              >
                Cursos anteriores
              </Button>
            )}
            {listing.data?.nextCursor && (
              <Button
                variant="outline"
                onClick={() => {
                  setCourseHistory((old) => [...old, courseCursor]);
                  setCourseCursor(listing.data!.nextCursor!);
                  setCourseId("");
                  setCursor(undefined);
                  setHistory([]);
                }}
              >
                Próximos cursos
              </Button>
            )}
          </div>
          {person && (
            <>
              <div className="grid gap-3 sm:grid-cols-3">
                <Stat label="Matrículas neste curso" value={String(enrollments.length)} />
                <Stat label="Aulas concluídas na versão atual" value={String(completions.length)} />
                <Stat label="Aulas publicadas da matrícula" value={String(lessons.length)} />
              </div>
              <Panel title="Vínculos do aluno">
                <ul className="space-y-2 text-sm">
                  {enrollments.map((row) => (
                    <li key={row.id}>
                      {data?.classes.find((group) => group.id === row.classId)?.title ??
                        "Conteúdo comum do curso"}{" "}
                      ·{" "}
                      {row.status === "active"
                        ? "Ativa"
                        : row.status === "suspended"
                          ? "Suspensa"
                          : "Encerrada"}
                    </li>
                  ))}
                </ul>
              </Panel>
              <Panel title="Avaliações">
                <Button asChild variant="outline">
                  <Link to="/professor/avaliacoes">Abrir avaliações e correções</Link>
                </Button>
              </Panel>
            </>
          )}
          {!studentId && people.length > 0 && (
            <Table
              head={["Aluno", "Identificação da conta", "Perfil"]}
              rows={people.map((person) => [
                person.displayName,
                <span key="id" className="break-all">
                  {person.userId}
                </span>,
                <Button asChild key="profile" variant="outline">
                  <Link
                    to="/professor/alunos/$id"
                    params={{ id: person.userId }}
                    search={{ courseId }}
                  >
                    Abrir perfil
                  </Link>
                </Button>,
              ])}
            />
          )}
          {!loading && !people.length && !error && (
            <Panel>Nenhum aluno autorizado neste curso.</Panel>
          )}
          {!studentId && (
            <div className="flex gap-2">
              {history.length > 0 && (
                <Button
                  variant="outline"
                  onClick={() => {
                    setCursor(history.at(-1));
                    setHistory((old) => old.slice(0, -1));
                  }}
                >
                  Alunos anteriores
                </Button>
              )}
              {roster?.data.nextCursor && (
                <Button
                  variant="outline"
                  onClick={() => {
                    setHistory((old) => [...old, cursor]);
                    setCursor(roster.data.nextCursor!);
                  }}
                >
                  Próximos alunos
                </Button>
              )}
            </div>
          )}
        </div>
      </Page>
    </AppShell>
  );
}
export function TeacherDashboard() {
  const { account } = useAccount();
  const { data, loading, error, refresh } = useAcademyCatalog({ limit: 20 });
  const students = new Set(
    teachingEnrollments(data, account?.id, !!account?.roles.includes("admin"))
      .filter((row) => row.status === "active")
      .map((row) => row.studentUserId),
  );
  const upcoming =
    data?.lessons
      .filter(
        (lesson) =>
          lesson.kind === "live" &&
          lesson.status === "published" &&
          !lesson.endedAt &&
          lesson.startsAt &&
          Date.parse(lesson.startsAt) >= Date.now(),
      )
      .sort((a, b) => Date.parse(a.startsAt!) - Date.parse(b.startsAt!)) ?? [];
  return (
    <AppShell role="professor">
      <Page>
        <div className="space-y-4">
          <PageHead
            title={`Olá, ${account?.profile.display_name?.split(" ")[0] || "professor"}`}
            sub="Cursos, aulas e matrículas confirmados na plataforma."
          >
            <Button variant="outline" onClick={refresh}>
              Atualizar painel
            </Button>
          </PageHead>
          <FormError error={error} />
          {loading && <p role="status">Carregando painel…</p>}
          {data && (
            <>
              <p className="text-xs text-muted-foreground">Resumo dos cursos desta página.</p>
              <div className="grid gap-3 sm:grid-cols-3">
                <Stat label="Cursos atribuídos" value={String(data.courses.length)} />
                <Stat label="Alunos com matrícula ativa" value={String(students.size)} />
                <Stat
                  label="Aulas publicadas"
                  value={String(
                    data.lessons.filter((lesson) => lesson.status === "published").length,
                  )}
                />
              </div>
              <Panel title="Próximas aulas ao vivo cadastradas">
                {upcoming.length ? (
                  <ul className="space-y-3 text-sm">
                    {upcoming.slice(0, 10).map((lesson) => (
                      <li key={lesson.id}>
                        {lesson.title} · {new Date(lesson.startsAt!).toLocaleString("pt-BR")}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    Nenhuma próxima aula cadastrada nos cursos desta página.
                  </p>
                )}
              </Panel>
              <div className="flex flex-wrap gap-3">
                <Button asChild>
                  <Link to="/professor/cursos">Meus cursos e páginas seguintes</Link>
                </Button>
                <Button asChild variant="outline">
                  <Link to="/professor/alunos">Alunos das minhas turmas</Link>
                </Button>
                <Button asChild variant="outline">
                  <Link to="/professor/avaliacoes">Avaliações e correções</Link>
                </Button>
              </div>
            </>
          )}
        </div>
      </Page>
    </AppShell>
  );
}
