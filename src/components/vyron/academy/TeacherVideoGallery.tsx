import { useState } from "react";
import { AppShell, Page } from "../AppShell";
import { useAccount } from "../AuthProvider";
import { PageHead, Panel } from "../ui";
import { Button } from "@/components/ui/button";
import { courseCover } from "../data";
import { useAcademyCatalog } from "@/hooks/useAcademyCatalog";
import type { LessonDetails, CourseRecord } from "@/lib/academy/contracts";
import { FormError } from "./forms";
import { LessonEditor } from "./LessonEditor";
import { LegacyCatalogNotice } from "./LegacyCatalog";
import { PlayCircle, FileText, Radio, PenLine } from "lucide-react";

function statusLabel(status: LessonDetails["status"]) {
  if (status === "published")
    return {
      label: "Publicada",
      color: "bg-emerald-500/20 text-emerald-400 border-emerald-500/30",
    };
  if (status === "archived")
    return { label: "Arquivada", color: "bg-zinc-500/20 text-zinc-400 border-zinc-500/30" };
  return { label: "Rascunho", color: "bg-amber-500/20 text-amber-400 border-amber-500/30" };
}

function kindIcon(kind: LessonDetails["kind"], hasVideo: boolean) {
  if (kind === "live") return <Radio className="h-4 w-4" />;
  if (hasVideo) return <PlayCircle className="h-4 w-4" />;
  return <FileText className="h-4 w-4" />;
}

function kindLabel(kind: LessonDetails["kind"], hasVideo: boolean) {
  if (kind === "live") return "Ao vivo";
  if (hasVideo) return "Vídeo";
  return "Texto";
}

function LessonCard({
  lesson,
  course,
  onEdit,
}: {
  lesson: LessonDetails;
  course: CourseRecord | undefined;
  onEdit: () => void;
}) {
  const cover = courseCover(course?.language ?? "");
  const { label, color } = statusLabel(lesson.status);
  const hasVideo = !!lesson.videoUrl;

  return (
    <article className="group min-w-0 overflow-hidden rounded-xl border border-border bg-card transition-shadow hover:shadow-lg hover:shadow-black/20">
      {/* Capa com overlay e badges */}
      <div className="relative h-44 w-full overflow-hidden">
        <img
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
          src={cover}
          alt={`Capa do curso ${course?.language ?? ""}`}
          loading="lazy"
        />
        {/* Overlay gradiente */}
        <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-transparent" />

        {/* Badge de estado */}
        <span
          className={`absolute right-2 top-2 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${color}`}
        >
          {label}
        </span>

        {/* Badge de tipo */}
        <span className="absolute bottom-2 left-2 flex items-center gap-1 rounded-full bg-black/60 px-2.5 py-0.5 text-[11px] font-medium text-white backdrop-blur-sm">
          {kindIcon(lesson.kind, hasVideo)}
          {kindLabel(lesson.kind, hasVideo)}
        </span>
      </div>

      {/* Informações da aula */}
      <div className="space-y-3 p-4">
        <div>
          <h2 className="line-clamp-2 font-display text-base font-semibold leading-snug">
            {lesson.title}
          </h2>
          {course && (
            <p className="mt-1 text-xs text-muted-foreground">
              {course.language} · {course.level}
            </p>
          )}
        </div>

        <p className="text-xs text-muted-foreground">Versão {lesson.version}</p>

        <Button variant="outline" size="sm" className="w-full gap-2" onClick={onEdit}>
          <PenLine className="h-3.5 w-3.5" />
          Editar videoaula
        </Button>
      </div>
    </article>
  );
}

export function TeacherVideoGallery() {
  const { account } = useAccount();
  const [cursor, setCursor] = useState<string | undefined>(),
    [history, setHistory] = useState<(string | undefined)[]>([]);
  const { data, loading, error, refresh } = useAcademyCatalog({
    ...(cursor ? { cursor } : {}),
    limit: 40,
  });

  const [lessonEditor, setLessonEditor] = useState<string | null>(null);
  const [selectedCourseId, setSelectedCourseId] = useState<string | null>(null);

  // Filtra apenas aulas onde o professor logado é o responsável
  const myLessons =
    data?.lessons.filter(
      (lesson) => !account?.roles.includes("admin") && lesson.teacherUserId === account?.id,
    ) ??
    data?.lessons ??
    [];

  const editedLesson = myLessons.find((l) => l.id === lessonEditor);
  const editCourse = data?.courses.find(
    (c) => c.id === (editedLesson?.courseId ?? selectedCourseId),
  );

  const modules = data?.modules.filter((m) => m.courseId === editCourse?.id) ?? [];

  const classes = data?.classes ?? [];

  return (
    <AppShell role="professor">
      <Page>
        <div className="space-y-6">
          <PageHead
            title="Minhas videoaulas"
            sub="Suas aulas gravadas com capa, nível e estado de publicação."
          >
            <Button variant="outline" onClick={refresh}>
              Atualizar
            </Button>
          </PageHead>

          <FormError error={error} />
          <LegacyCatalogNotice />

          {loading && (
            <p role="status" className="text-sm text-muted-foreground">
              Carregando suas aulas…
            </p>
          )}

          {/* Editor de aula inline */}
          {lessonEditor && editedLesson && editCourse && (
            <div className="rounded-xl border border-border bg-card p-4">
              <div className="mb-3 flex items-center justify-between">
                <p className="text-sm font-semibold text-muted-foreground">
                  Editando: <span className="text-foreground">{editedLesson.title}</span>
                </p>
                <Button variant="ghost" size="sm" onClick={() => setLessonEditor(null)}>
                  Fechar edição
                </Button>
              </div>
              <LessonEditor
                key={`${editedLesson.id}:${editedLesson.version}`}
                lesson={editedLesson}
                courseId={editCourse.id}
                modules={modules}
                classes={classes.filter((g) => g.courseId === editCourse.id)}
                allowedCommon={true}
                onSaved={() => {
                  setLessonEditor(null);
                  refresh();
                }}
              />
            </div>
          )}

          {/* Grid de cards */}
          {data && (
            <>
              {myLessons.length === 0 && !loading ? (
                <Panel>
                  <p className="text-sm text-muted-foreground">
                    Nenhuma videoaula encontrada para a sua conta. As aulas aparecem aqui conforme
                    são cadastradas e atribuídas ao seu perfil.
                  </p>
                </Panel>
              ) : (
                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                  {myLessons.map((lesson) => {
                    const course = data.courses.find((c) => c.id === lesson.courseId);
                    return (
                      <LessonCard
                        key={lesson.id}
                        lesson={lesson}
                        course={course}
                        onEdit={() => {
                          setSelectedCourseId(lesson.courseId);
                          setLessonEditor(lesson.id);
                          // Scroll até o editor
                          setTimeout(() => {
                            document.querySelector("[data-lesson-editor]")?.scrollIntoView({
                              behavior: "smooth",
                              block: "start",
                            });
                          }, 100);
                        }}
                      />
                    );
                  })}
                </div>
              )}

              {/* Paginação */}
              <div className="flex flex-wrap gap-2">
                {history.length > 0 && (
                  <Button
                    variant="outline"
                    onClick={() => {
                      setCursor(history.at(-1));
                      setHistory((old) => old.slice(0, -1));
                    }}
                  >
                    Aulas anteriores
                  </Button>
                )}
                {data.nextCursor && (
                  <Button
                    variant="outline"
                    onClick={() => {
                      setHistory((old) => [...old, cursor]);
                      setCursor(data.nextCursor!);
                    }}
                  >
                    Próximas aulas
                  </Button>
                )}
              </div>
            </>
          )}
        </div>
      </Page>
    </AppShell>
  );
}
