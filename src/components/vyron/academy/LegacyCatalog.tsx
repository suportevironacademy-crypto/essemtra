import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { AppShell, Page } from "../AppShell";
import { useAccount } from "../AuthProvider";
import { PageHead, Panel } from "../ui";
import { Button } from "@/components/ui/button";
import {
  getLegacyCatalogFn,
  getLegacyRecordFn,
  getLegacyRoomFn,
  getLegacyRecordingFn,
} from "@/lib/academy/legacy-catalog.functions";
import type { LegacyCatalogItem, LegacyCatalogQuery } from "@/lib/academy/legacy-catalog-contracts";
import { fieldClass, FormError } from "./forms";
const labels: Record<LegacyCatalogQuery["kind"], string> = {
  courses: "Cursos",
  lessons: "Aulas",
  materials: "Materiais",
  rooms: "Salas e encontros",
  progress: "Meu progresso anterior",
  enrollments: "Matrículas anteriores",
  plans: "Planos anteriores",
  certificates: "Certificados anteriores",
};
export function LegacyCatalogNotice() {
  return (
    <p className="rounded-lg border border-border bg-card p-3 text-sm text-muted-foreground">
      <Link className="font-medium text-primary underline underline-offset-4" to="/acervo">
        Consultar cursos, aulas e salas anteriores
      </Link>{" "}
      no acervo da plataforma.
    </p>
  );
}
function RegularizationNotice({ admin }: { admin: boolean }) {
  return (
    <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-3 text-sm">
      <p>
        Este registro precisa de regularização pela administração. O conteúdo reconhecido foi
        preservado; formatos e links inválidos não são abertos.
      </p>
      {admin ? (
        <p className="mt-2">
          Confira os vínculos por UUID, o curso e o arquivo oficial antes de cadastrar uma versão
          atual.{" "}
          <Link to="/admin/cursos" className="text-primary underline">
            Abrir cadastro de cursos
          </Link>
        </p>
      ) : null}
    </div>
  );
}
function LegacyDetail({
  id,
  room,
  admin,
  onCourse,
}: {
  id: string;
  room: boolean;
  admin: boolean;
  onCourse: (courseId: string, kind: "lessons" | "materials") => void;
}) {
  const { account } = useAccount();
  const query = useQuery({
    queryKey: ["legacy-detail", account?.id, id, room],
    retry: false,
    queryFn: async () => {
      if (room) {
        const result = await getLegacyRoomFn({ data: { id } });
        if (!result.ok) throw new Error(result.message);
        return { kind: "room" as const, record: result.data };
      }
      const result = await getLegacyRecordFn({ data: { id } });
      if (!result.ok) throw new Error(result.message);
      return { kind: "record" as const, record: result.data };
    },
  });
  const value = query.data;
  return (
    <div className="space-y-4">
      <FormError error={query.error?.message ?? null} />
      {query.isPending ? <p role="status">Carregando conteúdo anterior…</p> : null}
      {value ? (
        <>
          <Panel title={value.record.title}>
            <p className="mb-3 whitespace-pre-wrap text-sm text-muted-foreground">
              {value.record.description || "Descrição não cadastrada."}
            </p>
            {value.record.needsRegularization ? <RegularizationNotice admin={admin} /> : null}
            {value.kind === "record" ? (
              <>
                {value.record.body ? (
                  <div className="my-4 whitespace-pre-wrap break-words text-sm leading-7">
                    {value.record.body}
                  </div>
                ) : null}
                {value.record.transcript ? (
                  <div className="my-4 whitespace-pre-wrap break-words text-sm leading-7">
                    <h3 className="mb-2 font-semibold">Transcrição registrada</h3>
                    {value.record.transcript}
                  </div>
                ) : null}
                {value.record.completedAt ? (
                  <p className="my-3 text-sm">
                    Concluída em {new Date(value.record.completedAt).toLocaleString("pt-BR")}
                  </p>
                ) : null}
                <div className="mt-4 flex flex-wrap gap-3">
                  {value.record.videoUrl ? (
                    <Button asChild variant="outline">
                      <a href={value.record.videoUrl} target="_blank" rel="noreferrer">
                        Abrir vídeo oficial
                      </a>
                    </Button>
                  ) : null}
                  {value.record.url ? (
                    <Button asChild variant="outline">
                      <a href={value.record.url} target="_blank" rel="noreferrer">
                        Abrir arquivo oficial
                      </a>
                    </Button>
                  ) : null}
                  {value.record.kind === "courses" ? (
                    <>
                      <Button onClick={() => onCourse(id, "lessons")}>Ver aulas deste curso</Button>
                      <Button variant="outline" onClick={() => onCourse(id, "materials")}>
                        Ver materiais deste curso
                      </Button>
                    </>
                  ) : null}
                </div>
              </>
            ) : (
              <div className="space-y-3 text-sm">
                <p>
                  {[value.record.language, value.record.level, value.record.teacher]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                <p>
                  {[value.record.dateLabel, value.record.time].filter(Boolean).join(" · ") ||
                    "Horário não cadastrado"}
                </p>
                <p>
                  {value.record.closed
                    ? "Encontro encerrado"
                    : value.record.live
                      ? "Sala sinalizada ao vivo"
                      : "Encontro agendado"}
                </p>
                {value.record.meetingUrl ? (
                  <Button asChild>
                    <a href={value.record.meetingUrl} target="_blank" rel="noreferrer">
                      Abrir encontro oficial
                    </a>
                  </Button>
                ) : (
                  <p className="text-muted-foreground">
                    O link do encontro fica disponível conforme a reserva, o horário e a liberação
                    do professor.
                  </p>
                )}
                {value.record.transcript ? (
                  <div className="whitespace-pre-wrap break-words">
                    <h3 className="mb-2 font-semibold">Transcrição registrada</h3>
                    {value.record.transcript}
                  </div>
                ) : null}
                {value.record.recordingStatus === "ready" ? (
                  <LegacyRecording roomId={id} />
                ) : value.record.recordingStatus ? (
                  <p>
                    Gravação:{" "}
                    {value.record.recordingStatus === "disabled"
                      ? "Desativada"
                      : "Processamento registrado"}
                  </p>
                ) : null}
              </div>
            )}
            {admin ? (
              <details className="mt-5 text-xs text-muted-foreground">
                <summary>Identificação do registro anterior</summary>
                <p className="mt-2 break-all">
                  {value.record.id} · {value.record.version}
                </p>
              </details>
            ) : null}
          </Panel>
        </>
      ) : null}
    </div>
  );
}
function LegacyRecording({ roomId }: { roomId: string }) {
  const [url, setUrl] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null);
  const open = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await getLegacyRecordingFn({ data: { roomId } });
      if (result.ok) setUrl(result.data.url);
      else setError(result.message);
    } catch {
      setError("Não foi possível abrir a gravação anterior.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-3">
      <FormError error={error} />
      {url ? (
        <video
          className="aspect-video w-full rounded-lg border border-border"
          src={url}
          controls
          preload="metadata"
        >
          Seu navegador não suporta este vídeo.
        </video>
      ) : null}
      <Button variant="outline" disabled={busy} onClick={() => void open()}>
        {busy
          ? "Preparando gravação…"
          : url
            ? "Renovar acesso à gravação"
            : "Assistir à gravação anterior"}
      </Button>
    </div>
  );
}
export function LegacyCatalog() {
  const { account } = useAccount();
  const role = account?.roles.includes("admin")
    ? "admin"
    : account?.roles.includes("professor")
      ? "professor"
      : "aluno";
  const [kind, setKind] = useState<LegacyCatalogQuery["kind"]>("courses"),
    [cursor, setCursor] = useState<string | undefined>(),
    [history, setHistory] = useState<(string | undefined)[]>([]),
    [courseId, setCourseId] = useState<string | null>(null),
    [selected, setSelected] = useState<{ id: string; room: boolean } | null>(null);
  const query = useQuery({
    queryKey: ["legacy-catalog", account?.id, kind, cursor, courseId],
    enabled: !!account,
    retry: false,
    queryFn: async () => {
      const result = await getLegacyCatalogFn({
        data: { kind, limit: 20, ...(cursor ? { cursor } : {}), ...(courseId ? { courseId } : {}) },
      });
      if (!result.ok) throw new Error(result.message);
      return result.data;
    },
  });
  const selectCourse = (id: string, nextKind: "lessons" | "materials") => {
    setCourseId(id);
    setKind(nextKind);
    setCursor(undefined);
    setHistory([]);
    setSelected(null);
  };
  const open = (item: LegacyCatalogItem) =>
    setSelected({
      id: item.kind === "enrollments" ? item.courseId! : item.id,
      room: item.kind === "rooms",
    });
  return (
    <AppShell role={role}>
      <Page>
        <div className="space-y-4">
          <PageHead
            title="Acervo anterior"
            sub="Conteúdos, matrículas e conclusões preservados da plataforma. O acesso continua vinculado à sua conta."
          />
          <p className="text-sm text-muted-foreground">
            Os registros anteriores são consultados em sua versão original. Para usar um conteúdo
            nas novas ferramentas de IA, a administração deve conferir sua versão e os vínculos no
            cadastro atual.
          </p>
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex min-w-0 flex-col gap-2 text-sm">
              Consultar
              <select
                className={fieldClass}
                value={kind}
                onChange={(event) => {
                  setKind(event.target.value as LegacyCatalogQuery["kind"]);
                  setCourseId(null);
                  setCursor(undefined);
                  setHistory([]);
                  setSelected(null);
                }}
              >
                {Object.entries(labels).map(([value, label]) => (
                  <option value={value} key={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <Button variant="outline" onClick={() => void query.refetch()}>
              Atualizar acervo
            </Button>
            {courseId ? (
              <Button
                variant="outline"
                onClick={() => {
                  setCourseId(null);
                  setSelected(null);
                }}
              >
                Todos os cursos anteriores
              </Button>
            ) : null}
            {selected ? (
              <Button variant="outline" onClick={() => setSelected(null)}>
                Voltar à lista
              </Button>
            ) : null}
          </div>
          {selected ? (
            <LegacyDetail
              key={`${account?.id}:${selected.id}`}
              id={selected.id}
              room={selected.room}
              admin={role === "admin"}
              onCourse={selectCourse}
            />
          ) : (
            <>
              <FormError error={query.error?.message ?? null} />
              {query.isPending ? <p role="status">Carregando acervo…</p> : null}
              <div className="grid gap-4 md:grid-cols-2">
                {query.data?.items.map((item) => (
                  <Panel key={item.id} title={item.title}>
                    <div className="space-y-3 text-sm">
                      <p className="whitespace-pre-wrap text-muted-foreground">
                        {item.description || "Descrição não cadastrada."}
                      </p>
                      {item.completedAt ? (
                        <p>Concluída em {new Date(item.completedAt).toLocaleString("pt-BR")}</p>
                      ) : null}
                      {item.needsRegularization ? (
                        <p className="text-amber-400">Regularização necessária</p>
                      ) : null}
                      <Button
                        variant="outline"
                        aria-label={`Abrir ${item.title}`}
                        onClick={() => open(item)}
                      >
                        Abrir registro anterior
                      </Button>
                    </div>
                  </Panel>
                ))}
              </div>
              {!query.isPending && !query.isError && !query.data?.items.length ? (
                <Panel>Nenhum registro anterior disponível para sua conta nesta página.</Panel>
              ) : null}
              <div className="flex flex-wrap gap-3">
                {history.length ? (
                  <Button
                    variant="outline"
                    onClick={() => {
                      setCursor(history.at(-1));
                      setHistory((old) => old.slice(0, -1));
                    }}
                  >
                    Página anterior
                  </Button>
                ) : null}
                {query.data?.nextCursor ? (
                  <Button
                    variant="outline"
                    onClick={() => {
                      setHistory((old) => [...old, cursor]);
                      setCursor(query.data!.nextCursor!);
                    }}
                  >
                    Próxima página
                  </Button>
                ) : null}
              </div>
            </>
          )}
        </div>
      </Page>
    </AppShell>
  );
}
