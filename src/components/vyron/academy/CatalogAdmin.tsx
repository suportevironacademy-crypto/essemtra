import { useEffect, useState } from "react";
import { AppShell, Page } from "../AppShell";
import { useAccount } from "../AuthProvider";
import { PageHead, Panel, Table, Tabs } from "../ui";
import { Button } from "@/components/ui/button";
import { useAcademyCatalog } from "@/hooks/useAcademyCatalog";
import { courseSchema } from "@/lib/academy/contracts";
import type { CourseRecord, CourseModule, LessonDetails } from "@/lib/academy/contracts";
import { Field, fieldClass, FormError, useCatalogSave } from "./forms";
import { EnrollmentManager } from "./EnrollmentManager";
import { LessonEditor } from "./LessonEditor";
import { LegacyCatalogNotice } from "./LegacyCatalog";

function CourseEditor({
  course,
  onSaved,
}: {
  course?: CourseRecord;
  onSaved: (course: CourseRecord) => void;
}) {
  const [draft, setDraft] = useState<CourseRecord>(
    () =>
      course ?? {
        id: crypto.randomUUID(),
        slug: "",
        title: "",
        language: "",
        level: "",
        description: "",
        status: "draft",
        revision: 1,
      },
  );
  const { save, busy, error } = useCatalogSave();
  const update = (patch: Partial<CourseRecord>) => setDraft((old) => ({ ...old, ...patch }));
  return (
    <Panel title={course ? "Editar curso" : "Novo curso"}>
      <form
        noValidate
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          void (async () => {
            const result = await save(
              { entity: "course", record: draft, expectedRevision: course?.revision ?? 0 },
              "Curso salvo.",
            );
            if (result) onSaved(courseSchema.parse(result));
          })();
        }}
      >
        <FormError error={error} />
        <Field label="Título do curso">
          <input
            className={fieldClass}
            value={draft.title}
            onChange={(event) => update({ title: event.target.value })}
          />
        </Field>
        <Field label="Endereço do curso">
          <input
            className={fieldClass}
            value={draft.slug}
            onChange={(event) => update({ slug: event.target.value })}
          />
        </Field>
        <p className="text-xs text-muted-foreground">Use letras minúsculas, números e hífens.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Idioma do curso">
            <input
              className={fieldClass}
              value={draft.language}
              onChange={(event) => update({ language: event.target.value })}
            />
          </Field>
          <Field label="Nível do curso">
            <input
              className={fieldClass}
              value={draft.level}
              onChange={(event) => update({ level: event.target.value })}
            />
          </Field>
        </div>
        <Field label="Descrição do curso">
          <textarea
            className={fieldClass}
            rows={4}
            value={draft.description}
            onChange={(event) => update({ description: event.target.value })}
          />
        </Field>
        <Field label="Estado do curso">
          <select
            className={fieldClass}
            value={draft.status}
            onChange={(event) => update({ status: event.target.value as CourseRecord["status"] })}
          >
            <option value="draft">Rascunho</option>
            <option value="published">Publicado</option>
            <option value="archived">Arquivado</option>
          </select>
        </Field>
        <p className="text-xs text-muted-foreground">
          Criar ou publicar um curso não matricula alunos. Os vínculos são cadastrados
          separadamente.
        </p>
        <Button type="submit" disabled={busy}>
          Salvar curso
        </Button>
      </form>
    </Panel>
  );
}

export function CatalogAdmin({
  role,
  mode = "courses",
}: {
  role: "admin" | "professor";
  mode?: "courses" | "lessons" | "materials" | "enrollments";
}) {
  const { account } = useAccount();
  const [cursor, setCursor] = useState<string | undefined>(),
    [history, setHistory] = useState<(string | undefined)[]>([]),
    [courseId, setCourseId] = useState<string | null>(null);
  const listing = useAcademyCatalog({ ...(cursor ? { cursor } : {}), limit: 20 });
  const detail = useAcademyCatalog({
    ...(courseId ? { courseId } : {}),
    limit: 1,
    enabled: !!courseId,
  });
  const data = detail.data ?? listing.data;
  const course =
    data?.courses.find((row) => row.id === courseId) ??
    listing.data?.courses.find((row) => row.id === courseId);
  const [courseEditor, setCourseEditor] = useState<"new" | CourseRecord | null>(null),
    [lessonEditor, setLessonEditor] = useState<string | null>(null),
    [moduleDraft, setModuleDraft] = useState<CourseModule | null>(null),
    [newModule, setNewModule] = useState(false);
  const [tab, setTab] = useState(mode === "enrollments" ? "Vínculos e turmas" : "Conteúdo");
  const { save, busy, error } = useCatalogSave();
  useEffect(() => {
    if (!courseId && listing.data?.courses[0]) setCourseId(listing.data.courses[0].id);
  }, [courseId, listing.data]);
  const refresh = () => {
    listing.refresh();
    detail.refresh();
  };
  const assignments =
    data?.assignments.filter(
      (row) => row.courseId === courseId && row.teacherUserId === account?.id && row.active,
    ) ?? [];
  const common = role === "admin" || assignments.some((row) => row.classId === null);
  const canEdit = (lesson: LessonDetails) =>
    common || assignments.some((row) => row.classId === lesson.classId);
  const lessons = data?.lessons.filter((row) => row.courseId === courseId) ?? [],
    modules = data?.modules.filter((row) => row.courseId === courseId) ?? [];
  const editedLesson = lessons.find((row) => row.id === lessonEditor);
  const pageTitle =
    mode === "materials"
      ? "Materiais oficiais"
      : mode === "enrollments"
        ? "Matrículas e turmas"
        : mode === "lessons"
          ? "Aulas oficiais"
          : "Cursos oficiais";
  return (
    <AppShell role={role}>
      <Page>
        <div className="space-y-4">
          <PageHead
            title={pageTitle}
            sub={
              role === "admin"
                ? "Cadastre conteúdo e vínculos com base nos registros da plataforma."
                : "Conteúdo dos cursos e turmas atribuídos à sua conta."
            }
          >
            {role === "admin" && <Button onClick={() => setCourseEditor("new")}>Novo curso</Button>}
            <Button variant="outline" onClick={refresh}>
              Recarregar cadastros
            </Button>
          </PageHead>
          <FormError error={listing.error ?? detail.error ?? error} />
          <LegacyCatalogNotice />
          {(listing.loading || detail.loading) && (
            <p role="status" className="text-sm text-muted-foreground">
              Carregando catálogo…
            </p>
          )}
          {courseEditor && (
            <CourseEditor
              key={
                typeof courseEditor === "string"
                  ? courseEditor
                  : `${courseEditor.id}:${courseEditor.revision}`
              }
              {...(typeof courseEditor === "string" ? {} : { course: courseEditor })}
              onSaved={(saved) => {
                setCourseId(saved.id);
                setCourseEditor(null);
                refresh();
              }}
            />
          )}
          <Panel title="Curso em edição">
            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-0 flex-1">
                <Field label="Selecionar curso">
                  <select
                    className={fieldClass}
                    value={courseId ?? ""}
                    onChange={(event) => {
                      setCourseId(event.target.value || null);
                      setLessonEditor(null);
                      setModuleDraft(null);
                    }}
                  >
                    <option value="">Selecione um curso autorizado</option>
                    {listing.data?.courses.map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.title} · {row.level}
                      </option>
                    ))}
                    {course && !listing.data?.courses.some((row) => row.id === course.id) && (
                      <option value={course.id}>
                        {course.title} · {course.level}
                      </option>
                    )}
                  </select>
                </Field>
              </div>
              {role === "admin" && course && (
                <Button variant="outline" onClick={() => setCourseEditor(course)}>
                  Editar curso
                </Button>
              )}
            </div>
            <div className="mt-3 flex gap-2">
              {history.length > 0 && (
                <Button
                  variant="outline"
                  onClick={() => {
                    setCursor(history.at(-1));
                    setHistory((old) => old.slice(0, -1));
                    setCourseId(null);
                  }}
                >
                  Página anterior de cursos
                </Button>
              )}
              {listing.data?.nextCursor && (
                <Button
                  variant="outline"
                  onClick={() => {
                    setHistory((old) => [...old, cursor]);
                    setCursor(listing.data!.nextCursor!);
                    setCourseId(null);
                  }}
                >
                  Próxima página de cursos
                </Button>
              )}
            </div>
            {!listing.loading && !listing.data?.courses.length && (
              <p className="mt-3 text-sm text-muted-foreground">
                Nenhum curso disponível para esta conta. O administrador precisa cadastrar o curso e
                a atribuição.
              </p>
            )}
          </Panel>
          {course && data && (
            <>
              {role === "admin" && (
                <Tabs items={["Conteúdo", "Vínculos e turmas"]} value={tab} onChange={setTab} />
              )}
              {tab === "Vínculos e turmas" && role === "admin" ? (
                <EnrollmentManager
                  key={course.id}
                  courseId={course.id}
                  catalog={data}
                  onSaved={refresh}
                />
              ) : (
                <>
                  <Panel title={`${course.title} · ${course.level}`}>
                    <p className="whitespace-pre-wrap text-sm text-muted-foreground">
                      {course.description || "Sem descrição cadastrada."}
                    </p>
                    <p className="mt-2 text-xs text-muted-foreground">
                      Estado:{" "}
                      {course.status === "published"
                        ? "Publicado"
                        : course.status === "draft"
                          ? "Rascunho"
                          : "Arquivado"}{" "}
                      · Revisão {course.revision}
                    </p>
                  </Panel>
                  {common && mode !== "materials" && (
                    <Panel title="Módulos do curso">
                      <div className="mb-3 flex flex-wrap gap-2">
                        <Button
                          variant="outline"
                          onClick={() => {
                            setModuleDraft({
                              id: crypto.randomUUID(),
                              courseId: course.id,
                              title: "",
                              position: modules.length,
                              revision: 1,
                            });
                            setNewModule(true);
                          }}
                        >
                          Novo módulo
                        </Button>
                        {modules.map((module) => (
                          <Button
                            key={module.id}
                            variant="outline"
                            onClick={() => {
                              setModuleDraft(module);
                              setNewModule(false);
                            }}
                          >
                            {module.title}
                          </Button>
                        ))}
                      </div>
                      {moduleDraft && (
                        <form
                          noValidate
                          className="grid gap-3 sm:grid-cols-[1fr_100px_auto]"
                          onSubmit={(event) => {
                            event.preventDefault();
                            void (async () => {
                              const result = await save(
                                {
                                  entity: "module",
                                  record: moduleDraft,
                                  expectedRevision: newModule ? 0 : moduleDraft.revision,
                                },
                                "Módulo salvo.",
                              );
                              if (result) {
                                setModuleDraft(null);
                                refresh();
                              }
                            })();
                          }}
                        >
                          <Field label="Título do módulo">
                            <input
                              className={fieldClass}
                              value={moduleDraft.title}
                              onChange={(event) =>
                                setModuleDraft({ ...moduleDraft, title: event.target.value })
                              }
                            />
                          </Field>
                          <Field label="Ordem do módulo">
                            <input
                              className={fieldClass}
                              type="number"
                              min={0}
                              value={moduleDraft.position}
                              onChange={(event) =>
                                setModuleDraft({
                                  ...moduleDraft,
                                  position: Number(event.target.value),
                                })
                              }
                            />
                          </Field>
                          <Button type="submit" className="self-end" disabled={busy}>
                            Salvar módulo
                          </Button>
                        </form>
                      )}
                    </Panel>
                  )}
                  {mode !== "materials" && (
                    <>
                      <div className="flex flex-wrap gap-2">
                        <Button disabled={!modules.length} onClick={() => setLessonEditor("new")}>
                          Nova aula
                        </Button>
                        {lessonEditor && (
                          <Button variant="outline" onClick={() => setLessonEditor(null)}>
                            Fechar edição de aula
                          </Button>
                        )}
                      </div>
                      {lessonEditor && (
                        <LessonEditor
                          key={
                            editedLesson
                              ? `${editedLesson.id}:${editedLesson.version}`
                              : `new:${course.id}`
                          }
                          {...(editedLesson ? { lesson: editedLesson } : {})}
                          courseId={course.id}
                          modules={modules}
                          classes={data.classes.filter(
                            (group) =>
                              common || assignments.some((row) => row.classId === group.id),
                          )}
                          allowedCommon={common}
                          onSaved={() => {
                            setLessonEditor(null);
                            refresh();
                          }}
                        />
                      )}
                      {lessons.length ? (
                        <Table
                          head={["Aula", "Módulo", "Estado", "Versão", "Ação"]}
                          rows={lessons.map((lesson) => [
                            lesson.title,
                            modules.find((module) => module.id === lesson.moduleId)?.title ??
                              "Módulo cadastrado",
                            lesson.status === "published"
                              ? "Publicada"
                              : lesson.status === "draft"
                                ? "Rascunho"
                                : "Arquivada",
                            String(lesson.version),
                            canEdit(lesson) ? (
                              <Button
                                key="edit"
                                variant="outline"
                                onClick={() => setLessonEditor(lesson.id)}
                              >
                                Editar aula
                              </Button>
                            ) : (
                              "Somente leitura"
                            ),
                          ])}
                        />
                      ) : (
                        <Panel>Nenhuma aula cadastrada neste curso.</Panel>
                      )}
                    </>
                  )}
                  {mode === "materials" && (
                    <Panel title="Materiais das aulas">
                      {data.materials.filter((material) =>
                        lessons.some((lesson) => lesson.id === material.lessonId),
                      ).length ? (
                        <Table
                          head={["Aula", "Formato", "Extração"]}
                          rows={data.materials
                            .filter((material) =>
                              lessons.some((lesson) => lesson.id === material.lessonId),
                            )
                            .map((material) => [
                              lessons.find((lesson) => lesson.id === material.lessonId)?.title ??
                                material.lessonId,
                              material.mimeType,
                              material.extractionStatus === "ready"
                                ? "Conteúdo disponível"
                                : material.extractionStatus === "needs_content"
                                  ? "Texto necessário"
                                  : material.extractionStatus === "failed"
                                    ? "Falhou"
                                    : "Aguardando processamento",
                            ])}
                        />
                      ) : (
                        <p className="text-sm text-muted-foreground">
                          Nenhum material cadastrado nas versões atuais das aulas.
                        </p>
                      )}
                    </Panel>
                  )}
                </>
              )}
            </>
          )}
        </div>
      </Page>
    </AppShell>
  );
}
