import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  getEssentraDashboardFn,
  listJourneyDaysFn,
  toggleJourneyDayFn,
  type JourneyDayView,
} from "@/lib/essentra.functions";
import { meta } from "@/components/vyron/meta";
import { CalendarCheck, CheckCircle2, BookOpen, PenLine, Target, Circle } from "lucide-react";

export const Route = createFileRoute("/_authenticated/minha-jornada")({
  head: () => meta("Minha Jornada", "Acompanhe sua evolução e o planejamento de 30 dias."),
  component: MinhaJornadaPage,
});

function MinhaJornadaPage() {
  const [activeDay, setActiveDay] = useState<number | null>(null);
  const queryClient = useQueryClient();

  const dash = useQuery({
    queryKey: ["essentra-dashboard"],
    queryFn: () => getEssentraDashboardFn({ data: {} }),
  });

  const journey = useQuery({
    queryKey: ["journey-days"],
    queryFn: () => listJourneyDaysFn({ data: {} }),
  });

  const toggleDay = useMutation({
    mutationFn: (dayId: string) => toggleJourneyDayFn({ data: { dayId } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["journey-days"] }),
  });

  const d = dash.data?.ok ? dash.data.data : null;
  const days: JourneyDayView[] = journey.data?.ok ? journey.data.data : [];
  const completedDays = days.filter((day) => day.completed).length;
  const journeyPercent = days.length ? Math.round((completedDays * 100) / days.length) : 0;
  const selected = activeDay ? days.find((day) => day.dayNumber === activeDay) : null;

  return (
    <div className="mx-auto max-w-5xl space-y-10 p-6">
      <header>
        <h1 className="font-display text-3xl font-bold text-white">Minha Jornada</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
          Acompanhe sua evolução emocional. Este é um registro educacional da sua caminhada — não
          uma avaliação clínica de saúde.
        </p>
      </header>

      {/* Indicadores gerais */}
      {d && (
        <div className="grid gap-4 md:grid-cols-4">
          {[
            { label: "Aulas concluídas", value: d.completedLessons, hint: "em todos os cursos" },
            {
              label: "Dias de sequência",
              value: d.currentStreakDays,
              hint: "dias seguidos de estudo",
            },
            {
              label: "Tempo dedicado",
              value: `${d.totalWatchedMinutes} min`,
              hint: "assistindo às aulas",
            },
            {
              label: "Planejamento",
              value: `${journeyPercent}%`,
              hint: `${completedDays} de ${days.length} dias`,
            },
          ].map(({ label, value, hint }) => (
            <div key={label} className="rounded-xl border border-border bg-card p-5">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
              <p className="mt-2 font-display text-3xl font-bold text-primary">{value}</p>
              <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
            </div>
          ))}
        </div>
      )}

      {/* Planejamento de 30 dias */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 font-display text-xl font-semibold text-white">
            <CalendarCheck className="h-5 w-5 text-primary" />
            Planejamento de 30 dias
          </h2>
          {days.length > 0 && (
            <span className="text-xs text-muted-foreground">
              {completedDays}/{days.length} dias concluídos
            </span>
          )}
        </div>

        {journey.isLoading && (
          <p className="text-sm text-muted-foreground">Carregando planejamento…</p>
        )}

        {!journey.isLoading && days.length === 0 && (
          <div className="rounded-xl border border-border bg-card p-10 text-center">
            <CalendarCheck className="mx-auto h-10 w-10 text-primary/60" />
            <p className="mt-4 text-sm text-white/90">
              O planejamento de 30 dias será publicado pela equipe.
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Enquanto isso, continue assistindo às aulas do curso principal.
            </p>
          </div>
        )}

        {days.length > 0 && (
          <div className="grid grid-cols-5 gap-2 sm:grid-cols-6 md:grid-cols-10">
            {days.map((day) => (
              <button
                key={day.id}
                onClick={() => setActiveDay(activeDay === day.dayNumber ? null : day.dayNumber)}
                aria-pressed={activeDay === day.dayNumber}
                aria-label={`Dia ${day.dayNumber}${day.completed ? " — concluído" : ""}`}
                className={`flex aspect-square flex-col items-center justify-center gap-1 rounded-xl border text-xs font-semibold transition ${
                  activeDay === day.dayNumber
                    ? "border-primary bg-primary/15 text-white"
                    : day.completed
                      ? "border-primary/50 bg-primary/10 text-primary"
                      : "border-border bg-card text-muted-foreground hover:border-primary/40"
                }`}
              >
                <span className="text-[10px] uppercase opacity-70">Dia</span>
                <span className="text-base font-bold">{day.dayNumber}</span>
                {day.completed ? (
                  <CheckCircle2 className="h-3.5 w-3.5 text-primary" />
                ) : (
                  <Circle className="h-3.5 w-3.5 opacity-30" />
                )}
              </button>
            ))}
          </div>
        )}

        {/* Detail of selected day */}
        {selected && (
          <div className="space-y-4 rounded-xl border border-primary/40 bg-card p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs uppercase tracking-wide text-primary">Dia {selected.dayNumber}</p>
                <h3 className="mt-0.5 font-display text-lg font-bold text-white">{selected.title}</h3>
              </div>
              <button
                onClick={() => toggleDay.mutate(selected.id)}
                disabled={toggleDay.isPending}
                className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition ${
                  selected.completed
                    ? "border border-primary/50 text-primary hover:bg-primary/10"
                    : "bg-primary text-primary-foreground hover:bg-primary-glow"
                }`}
              >
                <CheckCircle2 className="h-4 w-4" />
                {selected.completed ? "Concluído — desfazer" : "Marcar como concluído"}
              </button>
            </div>

            {selected.lessonId && (
              <a
                href={`/aula/${selected.lessonId}`}
                className="flex items-center gap-3 rounded-lg border border-border bg-background p-3 text-sm text-white transition hover:border-primary"
              >
                <BookOpen className="h-4 w-4 text-primary" />
                <span className="flex-1">Aula recomendada do dia</span>
                <span className="text-xs text-primary">Abrir →</span>
              </a>
            )}

            {selected.activityText && (
              <div className="flex items-start gap-3 rounded-lg border border-border bg-background p-3">
                <Target className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Atividade prática
                  </p>
                  <p className="mt-1 whitespace-pre-wrap text-sm text-white/85">
                    {selected.activityText}
                  </p>
                </div>
              </div>
            )}

            {selected.reflectionPrompt && (
              <div className="flex items-start gap-3 rounded-lg border border-border bg-background p-3">
                <PenLine className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Para refletir
                  </p>
                  <p className="mt-1 whitespace-pre-wrap text-sm text-white/85">
                    {selected.reflectionPrompt}
                  </p>
                  <a
                    href="/diario"
                    className="mt-2 inline-block text-xs font-semibold text-primary hover:text-primary-glow"
                  >
                    Registrar no Diário Emocional →
                  </a>
                </div>
              </div>
            )}

            {selected.audioUrl && (
              <audio controls src={selected.audioUrl} className="w-full">
                Seu navegador não suporta áudio.
              </audio>
            )}

            {selected.goalText && (
              <p className="rounded-lg border border-primary/25 bg-primary/5 p-3 text-sm text-white/85">
                <strong className="text-primary">Meta do dia:</strong> {selected.goalText}
              </p>
            )}
          </div>
        )}
      </section>

      {/* Próximos passos */}
      {d?.nextLesson && (
        <section className="space-y-3">
          <h2 className="font-display text-xl font-semibold text-white">Próximos passos</h2>
          <a
            href={`/aula/${d.nextLesson.lessonId}`}
            className="flex items-center justify-between rounded-xl border border-border bg-card p-4 transition hover:border-primary"
          >
            <div>
              <p className="text-sm font-semibold text-white">{d.nextLesson.title}</p>
              <p className="text-xs text-muted-foreground">Continue de onde parou</p>
            </div>
            <span className="rounded-full bg-primary px-3 py-1 text-xs font-semibold text-primary-foreground">
              Continuar
            </span>
          </a>
        </section>
      )}
    </div>
  );
}
