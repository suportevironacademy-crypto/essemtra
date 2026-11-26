import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { AppShell, Page } from "../AppShell";
import { useAccount } from "../AuthProvider";
import { PageHead, Panel } from "../ui";
import { Button } from "@/components/ui/button";
import { useAcademyCatalog } from "@/hooks/useAcademyCatalog";
import { endLiveLessonFn, getLiveLessonFn } from "@/lib/academy/catalog.functions";
import type { LessonDetails } from "@/lib/academy/contracts";
import { StudentAssessments } from "../StudentAssessments";
import { LegacyCatalogNotice } from "./LegacyCatalog";
function useLiveRole() {
  const { account } = useAccount();
  return account?.roles.includes("admin")
    ? "admin"
    : account?.roles.includes("professor")
      ? "professor"
      : "aluno";
}
export function LiveLessons({ teacher = false }: { teacher?: boolean }) {
  const role = useLiveRole(),
    [cursor, setCursor] = useState<string | undefined>(),
    [history, setHistory] = useState<(string | undefined)[]>([]);
  const { data, loading, error, refresh } = useAcademyCatalog({
    limit: 20,
    ...(cursor ? { cursor } : {}),
  });
  const lessons =
    data?.lessons.filter(
      (lesson) => lesson.kind === "live" && (teacher || lesson.status === "published"),
    ) ?? [];
  return (
    <AppShell role={role}>
      <Page>
        <PageHead
          title={teacher ? "Minhas aulas ao vivo" : "Aulas ao vivo"}
          sub="Horários e conteúdo registrados nos cursos autorizados para sua conta."
        >
          <Button variant="outline" onClick={refresh}>
            Atualizar aulas
          </Button>
          {teacher && (
            <Button asChild variant="outline">
              <Link to="/professor/aulas">Cadastrar ou editar aula</Link>
            </Button>
          )}
        </PageHead>
        {error && <p role="alert">{error}</p>}
        <LegacyCatalogNotice />
        {loading && <p role="status">Carregando aulas…</p>}
        <div className="grid gap-4 md:grid-cols-2">
          {lessons.map((lesson) => (
            <Panel key={lesson.id} title={lesson.title}>
              <div className="space-y-3">
                <p className="text-sm text-muted-foreground">
                  {data?.courses.find((course) => course.id === lesson.courseId)?.title}
                </p>
                <p className="text-sm">
                  {lesson.endedAt
                    ? `Encerrada em ${new Date(lesson.endedAt).toLocaleString("pt-BR")}`
                    : lesson.startsAt
                      ? `Início: ${new Date(lesson.startsAt).toLocaleString("pt-BR")}`
                      : "Horário ainda não cadastrado."}{" "}
                  ·{" "}
                  {lesson.status === "draft"
                    ? "Rascunho"
                    : lesson.status === "archived"
                      ? "Arquivada"
                      : "Publicada"}
                </p>
                <Button asChild variant="outline">
                  <Link to="/sala/$id" params={{ id: lesson.id }}>
                    Abrir aula ao vivo
                  </Link>
                </Button>
              </div>
            </Panel>
          ))}
        </div>
        {!loading && !lessons.length && (
          <Panel>Nenhuma aula ao vivo disponível nesta página de cursos.</Panel>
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
          {data?.nextCursor && (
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
      </Page>
    </AppShell>
  );
}
export function LiveLessonRoom({ id }: { id: string }) {
  const { account } = useAccount();
  return <LiveRoomContent key={`${account?.id}:${id}`} id={id} />;
}
function LiveRoomContent({ id }: { id: string }) {
  const role = useLiveRole(),
    [lesson, setLesson] = useState<LessonDetails | null>(null),
    [error, setError] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [confirm, setConfirm] = useState(false),
    [cycle, setCycle] = useState(0);
  useEffect(() => {
    let active = true;
    setError(null);
    setLesson(null);
    void getLiveLessonFn({ data: { id } })
      .then((result) => {
        if (!active) return;
        if (result.ok) setLesson(result.data);
        else setError(result.message);
      })
      .catch(() => {
        if (active) setError("Não foi possível consultar a aula ao vivo.");
      });
    return () => {
      active = false;
    };
  }, [id, cycle]);
  const end = async () => {
    if (!lesson) return;
    setBusy(true);
    setError(null);
    try {
      const result = await endLiveLessonFn({
        data: { lessonId: lesson.id, expectedVersion: lesson.version },
      });
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setLesson(result.data);
      setConfirm(false);
    } catch {
      setError(
        "Não foi possível confirmar o encerramento. Atualize para consultar o estado salvo.",
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <AppShell role={role}>
      <Page>
        <PageHead
          title={lesson?.title ?? "Aula ao vivo"}
          sub="Conteúdo oficial, encerramento confirmado e atividades publicadas pelo professor."
        >
          <Button variant="outline" disabled={busy} onClick={() => setCycle((old) => old + 1)}>
            Atualizar aula
          </Button>
          <Button asChild variant="outline">
            <Link to="/atividade">Acompanhar atividade</Link>
          </Button>
        </PageHead>
        {error && <p role="alert">{error}</p>}
        {!lesson && !error && <p role="status">Carregando aula…</p>}
        {lesson && (
          <>
            <Panel title="Aula e encontro">
              <div className="space-y-4">
                <p className="text-sm">
                  {lesson.endedAt
                    ? `Encerrada em ${new Date(lesson.endedAt).toLocaleString("pt-BR")}`
                    : lesson.startsAt
                      ? `Início previsto: ${new Date(lesson.startsAt).toLocaleString("pt-BR")}`
                      : "Horário ainda não cadastrado."}
                </p>
                <p className="whitespace-pre-wrap text-sm">
                  {lesson.body || "Texto oficial ainda não cadastrado."}
                </p>
                {lesson.videoUrl ? (
                  <Button asChild variant="outline">
                    <a href={lesson.videoUrl} target="_blank" rel="noreferrer">
                      Abrir endereço oficial da aula
                    </a>
                  </Button>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    Endereço do encontro ainda não cadastrado. Consulte o professor.
                  </p>
                )}
                {role !== "aluno" && lesson.status === "published" && !lesson.endedAt && (
                  <Button disabled={busy} onClick={() => setConfirm(true)}>
                    Encerrar aula ao vivo
                  </Button>
                )}
                {confirm && (
                  <div
                    role="group"
                    aria-label="Confirmação do encerramento"
                    className="space-y-3 rounded-lg border p-3"
                  >
                    <p className="text-sm">
                      Confirmar o encerramento? O servidor registra o horário. A geração autorizada
                      cria um rascunho para revisão do professor.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button disabled={busy} onClick={() => void end()}>
                        Confirmar encerramento
                      </Button>
                      <Button variant="outline" disabled={busy} onClick={() => setConfirm(false)}>
                        Voltar
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </Panel>
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline">
                <Link to="/aula/$id" params={{ id: lesson.id }}>
                  Conteúdo e materiais
                </Link>
              </Button>
              <Button asChild variant="outline">
                <Link
                  to="/assistente"
                  search={{ courseId: lesson.courseId, lessonId: lesson.id, role }}
                >
                  Ajuda com esta aula
                </Link>
              </Button>
              {role !== "aluno" && (
                <Button asChild variant="outline">
                  <Link
                    to="/professor/avaliacoes"
                    search={{ courseId: lesson.courseId, lessonId: lesson.id, kind: "exercise" }}
                  >
                    Gerar ou revisar exercício
                  </Link>
                </Button>
              )}
            </div>
            {role === "aluno" && (
              <StudentAssessments courseId={lesson.courseId} lessonId={lesson.id} />
            )}
          </>
        )}
      </Page>
    </AppShell>
  );
}
