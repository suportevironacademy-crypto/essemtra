import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { listLiveClassesFn, toggleLiveReminderFn, type LiveClassView } from "@/lib/essentra.functions";
import { meta } from "@/components/vyron/meta";
import { AppShell, Page } from "@/components/vyron/AppShell";
import { PageHead, Panel } from "@/components/vyron/ui";
import { Radio, Bell, BellOff, CalendarPlus, Video, Clock, Archive } from "lucide-react";

export const Route = createFileRoute("/_authenticated/aulas-ao-vivo")({
  head: () => meta("Aulas ao Vivo", "Transmissões e encontros da sua jornada ESSENTRA."),
  component: AulasAoVivoPage,
});

function fmtDateTime(iso: string | null): string {
  if (!iso) return "Horário ainda não definido";
  return new Date(iso).toLocaleString("pt-BR", {
    weekday: "long",
    day: "2-digit",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function icsFor(cls: LiveClassView): string {
  const start = cls.startsAt ? new Date(cls.startsAt) : new Date();
  const end = new Date(start.getTime() + 90 * 60 * 1000);
  const fmt = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//ESSENTRA//Aulas ao Vivo//PT-BR",
    "BEGIN:VEVENT",
    `UID:${cls.lessonId}@essentra`,
    `DTSTART:${fmt(start)}`,
    `DTEND:${fmt(end)}`,
    `SUMMARY:${cls.title} — ESSENTRA`,
    `DESCRIPTION:Aula ao vivo do curso ${cls.courseTitle}. Acesse pela plataforma.`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
}

function LiveCard({ cls }: { cls: LiveClassView }) {
  const queryClient = useQueryClient();
  const reminder = useMutation({
    mutationFn: () => toggleLiveReminderFn({ data: { lessonId: cls.lessonId } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["essentra-live"] }),
  });

  const stateStyles: Record<LiveClassView["state"], string> = {
    live: "border-primary bg-primary/10",
    scheduled: "border-border bg-card",
    ended: "border-border bg-card opacity-70",
    unavailable: "border-border bg-card opacity-50",
  };
  const stateLabel: Record<LiveClassView["state"], string> = {
    live: "AO VIVO AGORA",
    scheduled: "Agendada",
    ended: "Encerrada",
    unavailable: "Indisponível",
  };

  function downloadIcs() {
    const blob = new Blob([icsFor(cls)], { type: "text/calendar" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `essentra-${cls.title.slice(0, 40).replace(/\s+/g, "-").toLowerCase()}.ics`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className={`rounded-xl border p-5 space-y-3 ${stateStyles[cls.state]}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
              cls.state === "live"
                ? "bg-primary text-primary-foreground"
                : "border border-border text-muted-foreground"
            }`}
          >
            {cls.state === "live" && <Radio className="h-3 w-3 animate-pulse" />}
            {stateLabel[cls.state]}
          </span>
          <h3 className="mt-2 font-display text-lg font-bold text-white">{cls.title}</h3>
          {cls.courseTitle && (
            <p className="text-xs text-muted-foreground">{cls.courseTitle}</p>
          )}
        </div>
      </div>

      <p className="flex items-center gap-2 text-sm text-white/85">
        <Clock className="h-4 w-4 shrink-0 text-primary" />
        {cls.state === "ended" && cls.endedAt
          ? `Encerrada em ${new Date(cls.endedAt).toLocaleString("pt-BR")}`
          : fmtDateTime(cls.startsAt)}
      </p>

      <div className="flex flex-wrap gap-2 pt-1">
        {cls.state === "live" && (
          <Link
            to="/sala/$id"
            params={{ id: cls.lessonId }}
            className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary-glow"
          >
            <Video className="h-4 w-4" /> Participar agora
          </Link>
        )}
        {cls.state === "scheduled" && (
          <>
            <button
              onClick={() => reminder.mutate()}
              className={`inline-flex items-center gap-2 rounded-lg border px-4 py-2 text-sm font-semibold transition ${
                cls.reminderSet
                  ? "border-primary text-primary"
                  : "border-border text-muted-foreground hover:border-primary hover:text-white"
              }`}
            >
              {cls.reminderSet ? <Bell className="h-4 w-4" /> : <BellOff className="h-4 w-4" />}
              {cls.reminderSet ? "Lembrete ativo" : "Lembrar-me"}
            </button>
            <button
              onClick={downloadIcs}
              className="inline-flex items-center gap-2 rounded-lg border border-border px-4 py-2 text-sm text-muted-foreground transition hover:border-primary hover:text-white"
            >
              <CalendarPlus className="h-4 w-4" /> Adicionar ao calendário
            </button>
          </>
        )}
        {cls.state === "ended" && (
          <Link
            to="/aula/$id"
            params={{ id: cls.lessonId }}
            className="inline-flex items-center gap-2 rounded-lg border border-border px-4 py-2 text-sm text-muted-foreground hover:border-primary hover:text-white"
          >
            <Archive className="h-4 w-4" /> Ver conteúdo da aula
          </Link>
        )}
      </div>
    </div>
  );
}

function AulasAoVivoPage() {
  const query = useQuery({
    queryKey: ["essentra-live"],
    queryFn: () => listLiveClassesFn({ data: {} }),
  });
  const classes = query.data?.ok ? query.data.data : [];
  const upcoming = classes.filter((c) => c.state !== "ended");
  const past = classes.filter((c) => c.state === "ended").reverse();

  return (
    <AppShell role="aluno">
      <Page>
        <PageHead
          title="Aulas ao Vivo"
          sub="Transmissões e encontros ao vivo com Murilo Uckerman."
        />
        {query.isLoading && <p role="status" className="text-sm text-muted-foreground">Carregando…</p>}
        {!query.isLoading && !classes.length && (
          <Panel>
            <p className="text-sm text-white/90">Nenhuma aula ao vivo agendada por enquanto.</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Fique atenta: as próximas transmissões aparecem aqui e no seu dashboard.
            </p>
          </Panel>
        )}

        {upcoming.length > 0 && (
          <section className="space-y-3">
            <h2 className="font-display text-lg font-semibold text-white">Próximas e ao vivo</h2>
            <div className="grid gap-4 md:grid-cols-2">
              {upcoming.map((cls) => (
                <LiveCard key={cls.lessonId} cls={cls} />
              ))}
            </div>
          </section>
        )}

        {past.length > 0 && (
          <section className="space-y-3">
            <h2 className="font-display text-lg font-semibold text-white">Histórico</h2>
            <div className="grid gap-4 md:grid-cols-2">
              {past.map((cls) => (
                <LiveCard key={cls.lessonId} cls={cls} />
              ))}
            </div>
          </section>
        )}
      </Page>
    </AppShell>
  );
}
