import { createFileRoute } from "@tanstack/react-router";
import { CalendarDays, Users } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { AppShell, Page } from "@/components/vyron/AppShell";
import { PageHead, Select, Tag, btnPrimary } from "@/components/vyron/ui";
import { meta } from "@/components/vyron/meta";
import { demo, useDemo } from "@/components/vyron/store";

export const Route = createFileRoute("/_authenticated/agendar")({
  head: () => meta("Agendar aula", "Escolha idioma, nível, data e horário e reserve sua vaga."),
  component: Agendar,
});

const DAYS = ["Hoje", "Amanhã", "Quarta", "Quinta", "Sexta", "Sábado"];

function Agendar() {
  const { rooms: all, bookings } = useDemo();
  const best = all.find((r) => r.lang === "Inglês" && r.level === "Nível 2" && !r.live)?.id;
  return (
    <AppShell role="aluno">
      <Page>
        <PageHead
          title="Agendar aula"
          sub="Priorizamos salas compatíveis com o seu nível atual (Inglês — Nível 2)."
        />
        <div className="grid items-end gap-3 rounded-lg border border-border bg-card p-4 sm:grid-cols-5">
          <Select label="Idioma" options={["Inglês", "Alemão", "Japonês", "Espanhol"]} />
          <Select label="Nível" options={["Nível 2", "Nível 1", "Nível 3"]} />
          <Select label="Data" options={DAYS} />
          <Select label="Horário" options={["Noite", "Manhã", "Tarde"]} />
          <Button
            variant="ghost"
            onClick={() => toast.success("Filtros aplicados")}
            className={btnPrimary}
          >
            Buscar salas
          </Button>
        </div>
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <CalendarDays className="h-4 w-4 text-primary" />
          {all.length} salas na sua semana
        </p>
        <div className="academy-days grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
          {DAYS.map((day) => {
            const dayRooms = all.filter((r) => r.date === day);
            if (!dayRooms.length) return null;
            return (
              <section
                key={day}
                aria-label={`Aulas de ${day}`}
                className="rounded-lg border border-border bg-card"
              >
                <header className="flex items-baseline justify-between gap-2 border-b border-border px-3 py-2.5">
                  <h2 className="font-display text-sm font-bold uppercase tracking-wide">{day}</h2>
                  <span className="shrink-0 text-[11px] text-muted-foreground">
                    {dayRooms.length} {dayRooms.length === 1 ? "sala" : "salas"}
                  </span>
                </header>
                <div className="space-y-2 p-2.5">
                  {dayRooms.map((r, i) => (
                    <article
                      key={r.id + i}
                      className="rounded-md border border-border bg-background/60 p-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-display text-lg font-bold leading-none">
                          {r.time}
                        </span>
                        {r.id === best && <Tag tone="live">Seu nível</Tag>}
                      </div>
                      <p className="mt-2 text-sm font-semibold leading-tight">
                        {r.lang} — {r.level}
                      </p>
                      {r.theme && <p className="text-xs text-primary">{r.theme}</p>}
                      <p className="text-xs text-muted-foreground">{r.prof}</p>
                      <p className="mt-2 flex items-center gap-1 text-[11px] text-muted-foreground">
                        <Users className="h-3 w-3" />
                        {r.seats}/{r.capacity} vagas
                      </p>
                      <Button
                        variant="ghost"
                        disabled={bookings.includes(r.id)}
                        onClick={() => {
                          demo.book(r.id);
                          toast.success(`Vaga reservada ${day} às ${r.time} com ${r.prof}`);
                        }}
                        className={`mt-2.5 w-full ${btnPrimary}`}
                      >
                        {bookings.includes(r.id) ? "Vaga reservada" : "Reservar vaga"}
                      </Button>
                    </article>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      </Page>
    </AppShell>
  );
}
