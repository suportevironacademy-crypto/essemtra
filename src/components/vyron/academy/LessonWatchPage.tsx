import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { CheckCircle2, ChevronDown, Lock } from "lucide-react";
import { AppShell } from "../AppShell";
import { useAccount } from "../AuthProvider";
import { Panel } from "../ui";
import { useAcademyCatalog } from "@/hooks/useAcademyCatalog";
import { getLessonFn, completeLessonFn } from "@/lib/academy/catalog.functions";
import { useVideoTracking } from "@/hooks/useVideoTracking";
import { VideoPlayer } from "./VideoPlayer";
import { StudentAssessments } from "../StudentAssessments";
import type { LessonDetails, LessonProgress } from "@/lib/academy/contracts";
import { FormError } from "./forms";

// ---------------------------------------------------------------------------
// Lesson watch page — brief item 7 ("experiência Netflix").
// Desktop: player 16:9 + module/lesson sidebar right. Mobile: player on top,
// playlist below. Progress and resume handled by useVideoTracking.
// ---------------------------------------------------------------------------

export function LessonWatchPage({ lessonId }: { lessonId: string }) {
  const { account } = useAccount();
  const navigate = useNavigate();
  const [loaded, setLoaded] = useState<{ actorId: string; lesson: LessonDetails } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [completion, setCompletion] = useState<LessonProgress | null>(null);
  const [openModules, setOpenModules] = useState<Record<string, boolean>>({});
  const [justCompleted, setJustCompleted] = useState(false);

  const lesson =
    loaded?.actorId === account?.id && loaded?.lesson.id === lessonId ? loaded.lesson : null;

  const catalog = useAcademyCatalog({
    ...(lesson ? { courseId: lesson.courseId } : {}),
    enabled: !!lesson,
  });

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoaded(null);
    setCompletion(null);
    setError(null);
    if (!account) {
      setLoading(false);
      return;
    }
    void getLessonFn({ data: { lessonId } })
      .then((result) => {
        if (!active) return;
        if (result.ok) setLoaded({ actorId: account.id, lesson: result.data });
        else setError(result.message);
      })
      .catch(() => {
        if (active) setError("Não foi possível carregar esta aula.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [lessonId, account?.id]);

  const isCompleted =
    !!lesson &&
    ((completion?.lessonId === lesson.id &&
      completion.version === lesson.version &&
      !!completion.completedAt) ||
      catalog.data?.progress.some(
        (row) =>
          row.userId === account?.id &&
          row.lessonId === lesson.id &&
          row.version === lesson.version &&
          !!row.completedAt,
      ) ||
      justCompleted);

  // Ordered playlist of modules with their published lessons.
  const playlist = useMemo(() => {
    if (!catalog.data) return [];
    const lessons = catalog.data.lessons.filter(
      (l) => l.status === "published" && l.kind !== "live",
    );
    return catalog.data.modules
      .sort((a, b) => a.position - b.position)
      .map((module) => ({
        module,
        lessons: lessons
          .filter((l) => l.moduleId === module.id)
          .sort((a, b) => a.position - b.position),
      }))
      .filter((group) => group.lessons.length > 0);
  }, [catalog.data]);

  // Flatten for prev/next navigation.
  const flatLessons = useMemo(
    () => playlist.flatMap((group) => group.lessons),
    [playlist],
  );
  const currentIndex = flatLessons.findIndex((l) => l.id === lessonId);
  const prevLesson = currentIndex > 0 ? flatLessons[currentIndex - 1] : null;
  const nextLesson =
    currentIndex >= 0 && currentIndex < flatLessons.length - 1
      ? flatLessons[currentIndex + 1]
      : null;

  const gotoLesson = (id: string) => {
    void navigate({ to: "/aula/$id", params: { id } });
  };

  const { percentWatched } = useVideoTracking({
    lessonId,
    version: lesson?.version,
    onComplete: () => {
      // Mark complete via existing RPC once 90% unique coverage is reached.
      if (lesson && !isCompleted) {
        void completeLessonFn({
          data: { lessonId: lesson.id, version: lesson.version },
        }).then((result) => {
          if (result.ok) {
            setCompletion(result.data);
            setJustCompleted(true);
            catalog.refresh();
          }
        });
      }
    },
  });

  // Open the module containing the current lesson by default.
  useEffect(() => {
    if (!lesson || !catalog.data) return;
    setOpenModules((old) =>
      lesson.moduleId in old ? old : { ...old, [lesson.moduleId]: true },
    );
  }, [lesson, catalog.data]);

  const loadingView = (
    <div className="flex min-h-[60vh] items-center justify-center">
      <p role="status" className="text-sm text-muted-foreground">
        Carregando aula…
      </p>
    </div>
  );

  if (loading) {
    return (
      <AppShell role="aluno">
        <div className="mx-auto max-w-7xl px-4 py-6">{loadingView}</div>
      </AppShell>
    );
  }

  if (error || !lesson) {
    return (
      <AppShell role="aluno">
        <div className="mx-auto max-w-3xl space-y-4 px-4 py-10">
          <FormError error={error ?? "Aula não encontrada."} />
          <Link to="/cursos" className="essentra-link text-sm">
            ← Voltar aos cursos
          </Link>
        </div>
      </AppShell>
    );
  }

  const course = catalog.data?.courses.find((row) => row.id === lesson.courseId);

  const player = lesson.videoUrl ? (
    <VideoPlayer
      key={lesson.id}
      src={lesson.videoUrl}
      lessonId={lesson.id}
      version={lesson.version}
      title={lesson.title}
      nextTitle={nextLesson?.title}
      hasNext={!!nextLesson}
      hasPrev={!!prevLesson}
      onNext={() => nextLesson && gotoLesson(nextLesson.id)}
      onPrev={() => prevLesson && gotoLesson(prevLesson.id)}
    />
  ) : (
    <Panel>
      <p className="text-sm text-muted-foreground">
        Esta aula ainda não possui vídeo cadastrado. O conteúdo está disponível abaixo.
      </p>
    </Panel>
  );

  return (
    <AppShell role="aluno">
      <div className="mx-auto max-w-[1500px] px-4 py-5">
        {/* Breadcrumb */}
        <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <Link to="/inicio" className="hover:text-foreground">
            Início
          </Link>
          <span>/</span>
          {course && (
            <>
              <Link to="/cursos/$slug" params={{ slug: course.slug }} className="hover:text-foreground">
                {course.title}
              </Link>
              <span>/</span>
            </>
          )}
          <span className="text-foreground">{lesson.title}</span>
          {isCompleted && (
            <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-bold uppercase text-primary">
              <CheckCircle2 className="h-3 w-3" /> Concluída
            </span>
          )}
        </div>

        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
          {/* Player + info */}
          <div className="min-w-0 space-y-4">
            {player}

            <div className="rounded-xl border border-border bg-card p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h1 className="font-display text-xl font-bold text-white">{lesson.title}</h1>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {percentWatched > 0
                      ? `${percentWatched}% assistido`
                      : "Ainda não iniciada"}
                    {isCompleted && " · Concluída ✓"}
                  </p>
                </div>
                {nextLesson && (
                  <button
                    onClick={() => gotoLesson(nextLesson.id)}
                    className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary-glow"
                  >
                    Próxima aula
                  </button>
                )}
              </div>

              {lesson.body && (
                <div className="mt-4 whitespace-pre-wrap break-words border-t border-border pt-4 text-sm leading-7 text-white/90">
                  {lesson.body}
                </div>
              )}
            </div>

            {lesson.kind === "live" && (
              <Panel>
                <p className="text-sm text-muted-foreground">
                  Esta é uma aula ao vivo.{" "}
                  <Link
                    to="/sala/$id"
                    params={{ id: lesson.id }}
                    className="essentra-link font-semibold"
                  >
                    Abrir encontro e atividades
                  </Link>
                </p>
              </Panel>
            )}

            <StudentAssessments
              key={`${account?.id}:${lesson.id}:${isCompleted}`}
              courseId={lesson.courseId}
              lessonId={lesson.id}
            />
          </div>

          {/* Playlist sidebar */}
          <aside className="min-w-0">
            <div className="rounded-xl border border-border bg-card">
              <div className="border-b border-border px-4 py-3">
                <h2 className="font-display text-sm font-bold uppercase tracking-wide text-white">
                  {course?.title ?? "Conteúdo do curso"}
                </h2>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  {flatLessons.length} aulas
                </p>
              </div>
              <div className="max-h-[70vh] overflow-y-auto p-2">
                {playlist.map(({ module, lessons }) => {
                  const open = openModules[module.id] ?? false;
                  const doneCount = lessons.filter((l) =>
                    catalog.data?.progress.some(
                      (row) =>
                        row.userId === account?.id &&
                        row.lessonId === l.id &&
                        row.version === l.version &&
                        !!row.completedAt,
                    ),
                  ).length;
                  return (
                    <div key={module.id} className="mb-1">
                      <button
                        onClick={() => setOpenModules((old) => ({ ...old, [module.id]: !open }))}
                        aria-expanded={open}
                        className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs font-semibold text-white hover:bg-white/5"
                      >
                        <span className="min-w-0 truncate">
                          {module.position + 1}. {module.title}
                          <span className="ml-2 font-normal text-muted-foreground">
                            {doneCount}/{lessons.length}
                          </span>
                        </span>
                        <ChevronDown
                          className={`h-4 w-4 shrink-0 text-muted-foreground transition ${open ? "rotate-180" : ""}`}
                        />
                      </button>
                      {open && (
                        <ul className="ml-2 border-l border-border/60 pl-1">
                          {lessons.map((l, idx) => {
                            const done = catalog.data?.progress.some(
                              (row) =>
                                row.userId === account?.id &&
                                row.lessonId === l.id &&
                                row.version === l.version &&
                                !!row.completedAt,
                            );
                            const active = l.id === lessonId;
                            return (
                              <li key={l.id}>
                                <button
                                  onClick={() => gotoLesson(l.id)}
                                  aria-current={active ? "true" : undefined}
                                  className={`flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs transition ${
                                    active
                                      ? "bg-primary/15 font-semibold text-primary"
                                      : "text-white/80 hover:bg-white/5"
                                  }`}
                                >
                                  {done ? (
                                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-primary" />
                                  ) : active ? (
                                    <span className="h-3.5 w-3.5 shrink-0 rounded-sm border border-primary" />
                                  ) : (
                                    <Lock className="h-3.5 w-3.5 shrink-0 text-muted-foreground/40" />
                                  )}
                                  <span className="min-w-0 flex-1 truncate">
                                    {idx + 1}. {l.title}
                                  </span>
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                  );
                })}
                {!playlist.length && (
                  <p className="px-3 py-4 text-xs text-muted-foreground">
                    Nenhuma aula publicada neste curso ainda.
                  </p>
                )}
              </div>
            </div>
          </aside>
        </div>
      </div>
    </AppShell>
  );
}