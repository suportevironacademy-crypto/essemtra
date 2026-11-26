import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { AppShell, Page } from "../AppShell";
import { useAccount } from "../AuthProvider";
import { Bar, PageHead, Panel } from "../ui";
import { Button } from "@/components/ui/button";
import { courseCover } from "../data";
import { useAcademyCatalog } from "@/hooks/useAcademyCatalog";
import { getLessonFn, completeLessonFn } from "@/lib/academy/catalog.functions";
import type {
  CatalogPage,
  CourseRecord,
  LessonDetails,
  LessonProgress,
} from "@/lib/academy/contracts";
import { FormError } from "./forms";
import { StudentAssessments } from "../StudentAssessments";
import { AssessmentProgress } from "../ai/AssessmentProgress";
import { LegacyCatalogNotice } from "./LegacyCatalog";

export function progressFor(data: CatalogPage, courseId: string, userId: string) {
  const lessons = data.lessons.filter(
    (row) => row.courseId === courseId && row.status === "published",
  );
  const completed = lessons.filter((lesson) =>
    data.progress.some(
      (row) =>
        row.userId === userId &&
        row.lessonId === lesson.id &&
        row.version === lesson.version &&
        row.completedAt !== null,
    ),
  ).length;
  return {
    total: lessons.length,
    completed,
    percent: lessons.length ? Math.round((completed * 100) / lessons.length) : null,
  };
}
function CourseProgress({
  data,
  course,
  userId,
}: {
  data: CatalogPage;
  course: CourseRecord;
  userId: string;
}) {
  const progress = progressFor(data, course.id, userId);
  return (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground">
        {progress.total
          ? `${progress.completed} de ${progress.total} aulas concluídas`
          : "Sem aulas publicadas"}
      </p>
      {progress.percent !== null && (
        <>
          <Bar v={progress.percent} />
          <p className="text-xs">{progress.percent}% concluído</p>
        </>
      )}
    </div>
  );
}
export function StudentCoursePage({
  home = false,
  progressOnly = false,
}: {
  home?: boolean;
  progressOnly?: boolean;
}) {
  const { account } = useAccount();
  const [cursor, setCursor] = useState<string | undefined>(),
    [history, setHistory] = useState<(string | undefined)[]>([]);
  const { data, loading, error, refresh } = useAcademyCatalog({
    ...(cursor ? { cursor } : {}),
    limit: 20,
  });
  return (
    <AppShell role="aluno">
      <Page>
        <div className="academy-home space-y-5">
          <PageHead
            title={
              progressOnly
                ? "Meu progresso"
                : home
                  ? `Olá, ${account?.profile.display_name?.split(" ")[0] || "aluno"}`
                  : "Meus cursos"
            }
            sub={
              progressOnly
                ? "Conclusões registradas nas versões atuais das suas aulas."
                : "Cursos e aulas disponíveis para a sua matrícula."
            }
          >
            <Button variant="outline" onClick={refresh}>
              Atualizar cursos
            </Button>
          </PageHead>
          <FormError error={error} />
          <LegacyCatalogNotice />
          {loading && <p role="status">Carregando seus cursos…</p>}
          {progressOnly && <AssessmentProgress />}
          {data && (
            <>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {data.courses.map((course) => (
                  <article
                    key={course.id}
                    className="min-w-0 overflow-hidden rounded-lg border border-border bg-card"
                  >
                    {!progressOnly && (
                      <img
                        className="h-44 w-full object-cover"
                        src={courseCover(course.language)}
                        alt=""
                        loading="lazy"
                      />
                    )}
                    <div className="space-y-3 p-4">
                      <h2 className="font-display text-lg font-semibold">{course.title}</h2>
                      <p className="text-sm text-muted-foreground">
                        {course.language} · {course.level}
                      </p>
                      {!progressOnly && (
                        <p className="whitespace-pre-wrap text-sm text-muted-foreground">
                          {course.description || "Descrição ainda não cadastrada."}
                        </p>
                      )}
                      <CourseProgress data={data} course={course} userId={account?.id ?? ""} />
                      <Button asChild className="w-full">
                        <Link to="/cursos/$slug" params={{ slug: course.slug }}>
                          Abrir curso
                        </Link>
                      </Button>
                    </div>
                  </article>
                ))}
              </div>
              {!data.courses.length && !loading && (
                <Panel>
                  <p>Nenhum curso disponível para a sua conta.</p>
                  <p className="mt-2 text-sm text-muted-foreground">
                    Entre em contato com a administração para confirmar sua matrícula.
                  </p>
                </Panel>
              )}
              <div className="flex flex-wrap gap-2">
                {history.length > 0 && (
                  <Button
                    variant="outline"
                    onClick={() => {
                      setCursor(history.at(-1));
                      setHistory((old) => old.slice(0, -1));
                    }}
                  >
                    Cursos anteriores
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
                    Próximos cursos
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
export function CoursePage({ slug }: { slug: string }) {
  const { account } = useAccount();
  const { data, loading, error, refresh } = useAcademyCatalog({ slug });
  const course = data?.courses[0];
  return (
    <AppShell role="aluno">
      <Page>
        <div className="space-y-4">
          <PageHead
            title={course?.title ?? "Curso"}
            sub={
              course
                ? `${course.language} · ${course.level}`
                : "Conteúdo autorizado para a sua matrícula."
            }
          >
            <Button asChild variant="outline">
              <Link to="/cursos">Meus cursos</Link>
            </Button>
            <Button variant="outline" onClick={refresh}>
              Atualizar curso
            </Button>
          </PageHead>
          <FormError error={error} />
          {loading && <p role="status">Carregando curso…</p>}
          {course && data && (
            <>
              <Panel title="Sobre o curso">
                <p className="mb-4 whitespace-pre-wrap text-sm">
                  {course.description || "Descrição ainda não cadastrada."}
                </p>
                <CourseProgress course={course} data={data} userId={account?.id ?? ""} />
              </Panel>
              {data.modules.map((module) => (
                <Panel key={module.id} title={module.title}>
                  <ul className="space-y-3">
                    {data.lessons
                      .filter(
                        (lesson) => lesson.moduleId === module.id && lesson.status === "published",
                      )
                      .map((lesson) => {
                        const completed = data.progress.some(
                          (row) =>
                            row.userId === account?.id &&
                            row.lessonId === lesson.id &&
                            row.version === lesson.version &&
                            row.completedAt,
                        );
                        return (
                          <li
                            key={lesson.id}
                            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3"
                          >
                            <div className="min-w-0">
                              <p className="font-medium">{lesson.title}</p>
                              <p className="mt-1 text-xs text-muted-foreground">
                                {lesson.kind === "live"
                                  ? "Aula ao vivo"
                                  : lesson.videoUrl
                                    ? "Vídeo e conteúdo da aula"
                                    : "Aula em texto"}{" "}
                                · {completed ? "Concluída" : "Disponível"}
                              </p>
                            </div>
                            <Button asChild variant="outline">
                              <Link to="/aula/$id" params={{ id: lesson.id }}>
                                Abrir aula
                              </Link>
                            </Button>
                          </li>
                        );
                      })}
                  </ul>
                  {!data.lessons.some(
                    (lesson) => lesson.moduleId === module.id && lesson.status === "published",
                  ) && (
                    <p className="text-sm text-muted-foreground">
                      Nenhuma aula publicada neste módulo.
                    </p>
                  )}
                </Panel>
              ))}
              {!data.modules.length && <Panel>Nenhum módulo publicado neste curso.</Panel>}
            </>
          )}
        </div>
      </Page>
    </AppShell>
  );
}
function LessonVideo({ url }: { url: string }) {
  const [playing, setPlaying] = useState(false);
  const parsed = new URL(url);
  const youtube = ["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"].includes(
    parsed.hostname,
  )
    ? parsed.hostname === "youtu.be"
      ? parsed.pathname.slice(1)
      : (parsed.searchParams.get("v") ?? parsed.pathname.split("/").at(-1))
    : null;
  const vimeo = ["vimeo.com", "www.vimeo.com", "player.vimeo.com"].includes(parsed.hostname)
    ? parsed.pathname.split("/").at(-1)
    : null;
  const embedded =
    youtube && /^[\w-]{11}$/.test(youtube)
      ? `https://www.youtube-nocookie.com/embed/${youtube}`
      : vimeo && /^\d+$/.test(vimeo)
        ? `https://player.vimeo.com/video/${vimeo}`
        : null;
  if (embedded)
    return playing ? (
      <iframe
        className="aspect-video w-full rounded-lg border border-border"
        src={embedded}
        title="Vídeo oficial da aula"
        allow="fullscreen; picture-in-picture"
        allowFullScreen
      />
    ) : (
      <Panel>
        <Button onClick={() => setPlaying(true)}>Reproduzir vídeo da aula</Button>
      </Panel>
    );
  return (
    <video
      className="aspect-video w-full rounded-lg border border-border bg-black"
      controls
      preload="metadata"
      src={url}
    >
      Seu navegador não suporta este vídeo.{" "}
      <a href={url} target="_blank" rel="noreferrer">
        Abrir vídeo da aula
      </a>
    </video>
  );
}
export function LessonPage({ lessonId }: { lessonId: string }) {
  const { account } = useAccount();
  const [loaded, setLoaded] = useState<{ actorId: string; lesson: LessonDetails } | null>(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState<string | null>(null),
    [cycle, setCycle] = useState(0),
    [completing, setCompleting] = useState(false),
    [completion, setCompletion] = useState<LessonProgress | null>(null);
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
  }, [lessonId, account?.id, cycle]);
  const completed =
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
      ));
  const complete = async () => {
    if (!lesson) return;
    setCompleting(true);
    setError(null);
    try {
      const result = await completeLessonFn({
        data: { lessonId: lesson.id, version: lesson.version },
      });
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setCompletion(result.data);
      catalog.refresh();
    } catch {
      setError("Não foi possível confirmar a conclusão. Tente novamente.");
    } finally {
      setCompleting(false);
    }
  };
  const course = catalog.data?.courses.find((row) => row.id === lesson?.courseId);
  return (
    <AppShell role="aluno">
      <Page>
        <div className="mx-auto max-w-5xl space-y-4">
          <PageHead
            title={lesson?.title ?? "Aula"}
            sub={lesson ? `Versão ${lesson.version}` : "Conteúdo oficial do curso."}
          >
            <Button variant="outline" onClick={() => setCycle((value) => value + 1)}>
              Atualizar aula
            </Button>
            {course && (
              <Button asChild variant="outline">
                <Link to="/cursos/$slug" params={{ slug: course.slug }}>
                  Voltar ao curso
                </Link>
              </Button>
            )}
          </PageHead>
          <FormError error={error} />
          {loading && <p role="status">Carregando aula…</p>}
          {lesson && (
            <>
              {lesson.videoUrl ? (
                <LessonVideo key={lesson.videoUrl} url={lesson.videoUrl} />
              ) : (
                <Panel>
                  <p className="text-sm text-muted-foreground">
                    Aula em texto. Nenhum vídeo foi cadastrado.
                  </p>
                </Panel>
              )}
              {lesson.body && (
                <Panel title="Conteúdo da aula">
                  <div className="whitespace-pre-wrap break-words text-sm leading-7">
                    {lesson.body}
                  </div>
                </Panel>
              )}
              {lesson.transcript && (
                <Panel title="Transcrição oficial">
                  <div className="whitespace-pre-wrap break-words text-sm leading-7">
                    {lesson.transcript}
                  </div>
                </Panel>
              )}
              <Button asChild variant="outline">
                <a href={`/assistente?courseId=${lesson.courseId}&lessonId=${lesson.id}`}>
                  Preciso de ajuda
                </a>
              </Button>
              {lesson.kind === "live" && (
                <Button asChild variant="outline">
                  <Link to="/sala/$id" params={{ id: lesson.id }}>
                    Encontro e atividades da aula ao vivo
                  </Link>
                </Button>
              )}
              <Panel title="Conclusão da aula">
                {completed ? (
                  <p className="font-medium">Aula concluída</p>
                ) : (
                  <Button disabled={completing} onClick={() => void complete()}>
                    {completing ? "Confirmando…" : "Concluir aula"}
                  </Button>
                )}
              </Panel>
              <StudentAssessments
                key={`${account?.id}:${lesson.id}:${completed}`}
                courseId={lesson.courseId}
                lessonId={lesson.id}
              />
            </>
          )}
        </div>
      </Page>
    </AppShell>
  );
}
