import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  CalendarDays,
  Check,
  Clock,
  DoorOpen,
  Eye,
  Gauge,
  Radio,
  Users,
  Video,
} from "lucide-react";
import { AppShell, Page } from "../AppShell";
import { Button } from "@/components/ui/button";
import { FlagDE, FlagES, FlagFR, FlagJP, FlagUK } from "../Flags";
import { getTeacherLiveRoomsFn, type TeacherLiveRoom } from "@/lib/live-rooms.functions";

// Horário de Brasília: mesmo fuso usado pelo restante da plataforma.
const SP = "America/Sao_Paulo";

const todayInSP = (now = Date.now()) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: SP,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);

const timeLabel = (ms: number) =>
  new Intl.DateTimeFormat("pt-BR", { timeZone: SP, hour: "2-digit", minute: "2-digit" }).format(ms);

// Início da aula como timestamp. A data vem como AAAA-MM-DD e a hora como HH:MM.
function startAt(room: TeacherLiveRoom): number | null {
  const match = /(\d{1,2})[:h](\d{2})/.exec(room.time ?? "");
  if (!match || !/^\d{4}-\d{2}-\d{2}$/.test(room.date)) return null;
  const iso = `${room.date}T${String(match[1]).padStart(2, "0")}:${match[2]}:00-03:00`;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : ms;
}

type RoomState = "live" | "waiting" | "scheduled" | "ended" | "closed" | "unavailable";

function roomState(room: TeacherLiveRoom, now = Date.now()): RoomState {
  const start = startAt(room);
  if (start === null) return "unavailable";
  const end = start + (room.durationMinutes ?? 60) * 60_000;
  if (room.session?.status === "live" || room.live) return "live";
  if (room.session?.endedAt) return "ended";
  if (room.closed) return now >= end ? "ended" : "closed";
  if (now < start) return "scheduled";
  return now < end ? "waiting" : "ended";
}

const stateLabel: Record<RoomState, string> = {
  live: "Ao vivo",
  waiting: "Sala pronta",
  scheduled: "Em breve",
  ended: "Encerrada",
  closed: "Fechada",
  unavailable: "Data a confirmar",
};

function whenLabel(room: TeacherLiveRoom, today: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(room.date)) return room.time || "A confirmar";
  if (room.date === today) return `Hoje às ${room.time}`;
  const [y, m, d] = room.date.split("-");
  return `${d}/${m} às ${room.time}`;
}

function flagFor(lang: string) {
  const value = lang.toLowerCase();
  if (value.includes("alem") || value.includes("german")) return <FlagDE />;
  if (value.includes("japon")) return <FlagJP />;
  if (value.includes("espanh")) return <FlagES />;
  if (value.includes("franc")) return <FlagFR />;
  return <FlagUK />;
}

// A onda do cabeçalho é só decoração da marca; fica isolada para não interferir
// nos leitores de tela.
function HeaderWave() {
  return (
    <svg
      className="teacher-rooms-wave"
      viewBox="0 0 780 130"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="teacher-rooms-wave-gradient">
          <stop stopColor="#fd002d" stopOpacity="0" />
          <stop offset=".65" stopColor="#ff002c" />
          <stop offset="1" stopColor="#ff002c" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path
        d="M0 8C190 10 240 105 400 45S660-30 780 6"
        fill="none"
        stroke="url(#teacher-rooms-wave-gradient)"
        strokeWidth="1.5"
      />
      <path d="M0 8C190 10 240 105 400 45S660-30 780 6" fill="none" stroke="#9c0b2850" />
    </svg>
  );
}

// Uma única tela serve "Minhas salas" e "Aulas ao vivo": as duas listam as
// aulas do professor logado. Só o título muda, como na versão publicada.
export function TeacherLiveRooms({ title = "Aulas ao vivo" }: { title?: string }) {
  const [now, setNow] = useState(() => Date.now());
  const [tab, setTab] = useState<"today" | "upcoming" | "all">("today");
  const [detail, setDetail] = useState<TeacherLiveRoom | null>(null);

  // O painel atualiza sozinho a cada 20s, como na versão publicada.
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 20_000);
    const onFocus = () => setNow(Date.now());
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(id);
      window.removeEventListener("focus", onFocus);
    };
  }, []);

  const query = useQuery({
    queryKey: ["teacher-live-rooms"],
    queryFn: () => getTeacherLiveRoomsFn(),
    refetchInterval: 20_000,
  });

  const today = todayInSP(now);

  const rooms = useMemo(() => (query.data?.ok ? query.data.data.rooms : []), [query.data]);

  const mine = useMemo(() => {
    return [...rooms].sort((a, b) => {
      const closed = (room: TeacherLiveRoom) =>
        Number(["closed", "ended"].includes(roomState(room, now)));
      return closed(a) - closed(b) || (startAt(a) ?? Infinity) - (startAt(b) ?? Infinity);
    });
  }, [rooms, now]);

  const todayRooms = mine.filter((room) => room.date === today);
  const upcoming = mine.filter((room) => room.date > today);
  const next = mine.find((room) => !["closed", "ended"].includes(roomState(room, now))) ?? null;
  const liveNow = mine.filter((room) => roomState(room, now) === "live");

  const seats = todayRooms.reduce((sum, room) => sum + Math.max(0, room.seats), 0);
  const capacity = todayRooms.reduce((sum, room) => sum + Math.max(0, room.capacity), 0);
  const occupancy = capacity ? Math.min(100, Math.round((seats / capacity) * 100)) : null;

  const list = tab === "today" ? todayRooms : tab === "upcoming" ? upcoming : mine;
  const loading = query.isLoading;
  // Cobre tanto a falha devolvida pela função de servidor quanto a exceção de
  // rede/autenticação, para nunca exibir a lista vazia como se fosse real.
  const error = query.error
    ? "Não foi possível carregar suas aulas agora."
    : query.data && !query.data.ok
      ? query.data.message
      : null;

  const dateHeading = new Intl.DateTimeFormat("pt-BR", {
    timeZone: SP,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(now);

  return (
    <AppShell role="professor">
      <Page>
        <div className="teacher-rooms">
          <header className="teacher-rooms-heading">
            <HeaderWave />
            <div>
              <h1>{title}</h1>
              <p>
                Seus horários são definidos pelo administrador. Abra sua sala para iniciar a aula.
              </p>
            </div>
            <div className="teacher-rooms-date">
              <CalendarDays />
              <span>{dateHeading}</span>
            </div>
          </header>

          <div className="teacher-rooms-stats">
            <section>
              <span className="teacher-rooms-stat-icon">
                <Video />
              </span>
              <div>
                <p>Salas de hoje</p>
                <strong>{todayRooms.length}</strong>
                <small>de {mine.length} agendadas</small>
              </div>
              <CalendarDays className="teacher-rooms-stat-end" />
            </section>

            <section>
              <span className="teacher-rooms-stat-icon">
                <Clock />
              </span>
              <div>
                <p>Próxima aula</p>
                <strong>{next ? next.time : "—"}</strong>
                <small>{next ? `${next.lang} · ${next.level}` : "Nenhuma aula agendada"}</small>
              </div>
              {next && (
                <Link
                  to="/sala/$id"
                  params={{ id: next.id }}
                  className="teacher-rooms-next"
                  aria-label="Abrir próxima aula"
                >
                  <ArrowRight />
                </Link>
              )}
            </section>

            <section>
              <span className="teacher-rooms-stat-icon">
                <Users />
              </span>
              <div>
                <p>Alunos confirmados</p>
                <strong>{seats}</strong>
                <small>reservas nas salas de hoje</small>
              </div>
              <Users className="teacher-rooms-stat-end" />
            </section>

            <section>
              <span className="teacher-rooms-stat-icon">
                <Gauge />
              </span>
              <div>
                <p>Taxa de ocupação</p>
                <strong>{occupancy !== null ? `${occupancy}%` : "—"}</strong>
                <small>{todayRooms.length ? "média de hoje" : "Sem salas hoje"}</small>
              </div>
              <span
                className="teacher-rooms-occupancy-ring"
                style={{ "--room-occupancy": `${occupancy ?? 0}%` } as React.CSSProperties}
              />
            </section>
          </div>

          {liveNow.length > 0 && (
            <div className="teacher-rooms-empty" role="status" style={{ padding: "16px 20px" }}>
              <Radio style={{ color: "#ff183f" }} />
              <p>
                {liveNow.length === 1
                  ? `Sua aula de ${liveNow[0]!.lang} está ao vivo agora.`
                  : `${liveNow.length} aulas estão ao vivo agora.`}
              </p>
            </div>
          )}

          <div className="teacher-rooms-tabs">
            <div className="teacher-rooms-list-heading">
              <div>
                <h2>Minhas salas agendadas</h2>
                <p>Acompanhe suas aulas, abra a sala no horário e gerencie suas turmas.</p>
              </div>
              <div className="teacher-rooms-tab-list" role="tablist" aria-label="Filtrar salas">
                {(
                  [
                    ["today", "Hoje", todayRooms.length],
                    ["upcoming", "Próximas", upcoming.length],
                    ["all", "Todas", mine.length],
                  ] as const
                ).map(([key, label, count]) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={tab === key}
                    onClick={() => setTab(key)}
                  >
                    {label} ({count})
                  </button>
                ))}
              </div>
            </div>

            {error ? (
              <div className="teacher-rooms-empty" role="alert">
                <CalendarDays />
                <p>{error}</p>
                <Button variant="outline" onClick={() => void query.refetch()}>
                  Tentar novamente
                </Button>
              </div>
            ) : loading ? (
              <div className="teacher-rooms-empty">
                <CalendarDays />
                <p>Carregando seus horários…</p>
              </div>
            ) : list.length ? (
              <div className="teacher-rooms-grid">
                {list.map((room) => {
                  const state = roomState(room, now);
                  const start = startAt(room);
                  const end = start !== null ? start + (room.durationMinutes ?? 60) * 60_000 : null;
                  const pct = room.capacity
                    ? Math.min(100, Math.max(0, Math.round((room.seats / room.capacity) * 100)))
                    : 0;
                  const isNext = room.id === next?.id;
                  return (
                    <article
                      key={room.id}
                      className={`teacher-room-card${isNext ? " is-next" : ""}`}
                      aria-label={`${room.lang} — ${room.level}`}
                    >
                      <div className="teacher-room-cover-shade" />
                      <div className="teacher-room-badges">
                        {isNext && (
                          <span className="teacher-room-next-badge">
                            <Clock />
                            Próxima aula
                          </span>
                        )}
                        <span className="teacher-room-time-badge">
                          {isNext && <Clock />}
                          {whenLabel(room, today)}
                        </span>
                      </div>

                      <div className="teacher-room-language">
                        <span className="teacher-room-flag" aria-hidden="true">
                          {flagFor(room.lang)}
                        </span>
                        <div>
                          <h3>{room.theme || `${room.lang} — ${room.level}`}</h3>
                          <p>{room.courseTitle || `${room.lang} · ${room.level}`}</p>
                        </div>
                      </div>

                      <div className="teacher-room-info">
                        <div>
                          <p>
                            <CalendarDays />
                            {start !== null && end !== null
                              ? `${timeLabel(start)} - ${timeLabel(end)}`
                              : "Horário a confirmar"}
                          </p>
                          <p>
                            <Users />
                            {room.students.length}/{room.capacity} alunos
                          </p>
                        </div>
                        <span className={`teacher-room-status ${state}`}>{stateLabel[state]}</span>
                        <p className="teacher-room-professor">
                          <Check />
                          {room.lessonTitle || "Aula ao vivo do curso"}
                        </p>
                      </div>

                      <div className="teacher-room-reservations">
                        <div>
                          <span>
                            <Users />
                            {room.seats}/{room.capacity} reservas
                          </span>
                          <strong>{pct}%</strong>
                        </div>
                        <div
                          role="progressbar"
                          aria-label={`Ocupação: ${room.lang} — ${room.level}`}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-valuenow={pct}
                          className="teacher-room-track"
                        >
                          <span style={{ width: `${pct}%` }} />
                        </div>
                      </div>

                      <div className="teacher-room-actions">
                        <Link to="/sala/$id" params={{ id: room.id }} className="teacher-room-open">
                          <DoorOpen />
                          Abrir sala
                        </Link>
                        <button type="button" onClick={() => setDetail(room)}>
                          <Eye />
                          Ver detalhes
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="teacher-rooms-empty">
                <CalendarDays />
                <p>
                  {tab === "today"
                    ? "Nenhuma aula agendada para hoje."
                    : tab === "upcoming"
                      ? "Nenhuma próxima aula agendada."
                      : "Nenhum horário atribuído. Aguarde a programação do administrador."}
                </p>
                {tab === "today" && upcoming.length > 0 && (
                  <button type="button" onClick={() => setTab("upcoming")}>
                    Ver próximas aulas
                  </button>
                )}
              </div>
            )}
          </div>

          {detail && (
            <div
              role="dialog"
              aria-modal="true"
              aria-label={detail.theme || detail.lang}
              className="teacher-room-details"
              onClick={(event) => {
                if (event.target === event.currentTarget) setDetail(null);
              }}
            >
              <div>
                <h2>{detail.theme || detail.courseTitle || detail.lang || "Detalhes da sala"}</h2>
                <p>Informações da aula programada pela administração.</p>
                <dl>
                  <div>
                    <dt>Idioma e nível</dt>
                    <dd>
                      {detail.lang} · {detail.level}
                    </dd>
                  </div>
                  <div>
                    <dt>Curso e aula</dt>
                    <dd>
                      {detail.courseTitle || "Curso não vinculado"}
                      {detail.lessonTitle ? ` · ${detail.lessonTitle}` : ""}
                    </dd>
                  </div>
                  <div>
                    <dt>Data</dt>
                    <dd>{detail.date || "A confirmar"}</dd>
                  </div>
                  <div>
                    <dt>Horário de Brasília</dt>
                    <dd>
                      {detail.time} · {detail.durationMinutes ?? 60} minutos
                    </dd>
                  </div>
                  <div>
                    <dt>Reservas</dt>
                    <dd>
                      {detail.seats} de {detail.capacity} vagas
                    </dd>
                  </div>
                  <div>
                    <dt>Situação</dt>
                    <dd>{stateLabel[roomState(detail, now)]}</dd>
                  </div>
                </dl>

                <div>
                  <h3 style={{ marginBottom: 8 }}>Alunos confirmados</h3>
                  {detail.students.length ? (
                    <ul style={{ display: "grid", gap: 6 }}>
                      {detail.students.map((student) => (
                        <li key={student.key}>{student.name}</li>
                      ))}
                    </ul>
                  ) : (
                    <p>Nenhum aluno reservou esta sala ainda.</p>
                  )}
                </div>

                {detail.desc && <p className="teacher-room-description">{detail.desc}</p>}
                <Link to="/sala/$id" params={{ id: detail.id }} className="teacher-room-open">
                  <DoorOpen />
                  Abrir sala
                </Link>
                <Button variant="outline" onClick={() => setDetail(null)}>
                  Fechar
                </Button>
              </div>
            </div>
          )}
        </div>
      </Page>
    </AppShell>
  );
}
