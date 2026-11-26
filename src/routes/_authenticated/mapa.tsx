import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  listPersonalHistoryFn,
  upsertPersonalHistoryFn,
  deletePersonalHistoryFn,
} from "@/lib/essentra.functions";
import { meta } from "@/components/vyron/meta";
import { Compass, Trash2, Pencil, Plus } from "lucide-react";

export const Route = createFileRoute("/_authenticated/mapa")({
  head: () => meta("Mapa da Minha História", "Organize sua trajetória pessoal na ESSENTRA."),
  component: MapaPage,
});

const CATEGORIES = [
  "momento",
  "experiencia",
  "aprendizado",
  "padrao",
  "mudanca",
  "objetivo",
] as const;

const CATEGORY_LABELS: Record<(typeof CATEGORIES)[number], string> = {
  momento: "Momento importante",
  experiencia: "Experiência marcante",
  aprendizado: "Aprendizado",
  padrao: "Padrão percebido",
  mudanca: "Mudança pessoal",
  objetivo: "Objetivo futuro",
};

type HistoryEntry = {
  id: string;
  eventDate: string | null;
  title: string;
  description: string | null;
  category: (typeof CATEGORIES)[number] | null;
};

function MapaPage() {
  const queryClient = useQueryClient();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<{
    eventDate: string;
    title: string;
    description: string;
    category: (typeof CATEGORIES)[number] | "";
  }>({
    eventDate: "",
    title: "",
    description: "",
    category: "",
  });
  const [formOpen, setFormOpen] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ["personal-history"],
    queryFn: () => listPersonalHistoryFn({ data: {} }),
  });

  const saveMutation = useMutation({
    mutationFn: (input: {
      id?: string;
      eventDate: string | null;
      title: string;
      description: string | null;
      category: (typeof CATEGORIES)[number] | "";
    }) =>
      upsertPersonalHistoryFn({
        data: {
          ...(input.id ? { id: input.id } : {}),
          eventDate: input.eventDate || null,
          title: input.title,
          description: input.description || null,
          category:
            input.category === "" || input.category === null
              ? null
              : (input.category as (typeof CATEGORIES)[number]),
        },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["personal-history"] });
      resetForm();
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deletePersonalHistoryFn({ data: { id } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["personal-history"] }),
  });

  const entries = (data?.ok ? data.data : []) as HistoryEntry[];

  function resetForm() {
    setEditingId(null);
    setFormOpen(false);
    setForm({ eventDate: "", title: "", description: "", category: "" });
  }

  function startEdit(entry: HistoryEntry) {
    setEditingId(entry.id);
    setFormOpen(true);
    setForm({
      eventDate: entry.eventDate ?? "",
      title: entry.title,
      description: entry.description ?? "",
      category: entry.category ?? "",
    } as typeof form);
  }

  const canSave = form.title.trim().length > 0 && saveMutation.isPending === false;

  return (
    <div className="mx-auto max-w-4xl space-y-8 p-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold text-white">Mapa da Minha História</h1>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
            Organize sua trajetória: momentos importantes, padrões percebidos e objetivos futuros.
            Tudo fica privado, visível apenas para você.
          </p>
        </div>
        {!formOpen && (
          <button
            onClick={() => setFormOpen(true)}
            className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary-glow"
          >
            <Plus className="h-4 w-4" /> Novo registro
          </button>
        )}
      </header>

      {formOpen && (
        <section className="space-y-4 rounded-xl border border-border bg-card p-6">
          <h2 className="font-display text-lg font-semibold text-white">
            {editingId ? "Editar registro" : "Novo registro"}
          </h2>

          <div className="grid gap-4 md:grid-cols-2">
            <label className="space-y-1">
              <span className="text-xs uppercase tracking-wide text-muted-foreground">
                Quando aconteceu (ou vai acontecer)
              </span>
              <input
                type="date"
                value={form.eventDate}
                onChange={(e) => setForm({ ...form, eventDate: e.target.value })}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-white focus:border-primary focus:outline-none"
              />
            </label>

            <label className="space-y-1">
              <span className="text-xs uppercase tracking-wide text-muted-foreground">
                Categoria
              </span>
              <select
                value={form.category}
                onChange={(e) =>
                  setForm({
                    ...form,
                    category: e.target.value as typeof form.category,
                  })
                }
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-white focus:border-primary focus:outline-none"
              >
                <option value="">Sem categoria</option>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {CATEGORY_LABELS[c]}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="block space-y-1">
            <span className="text-xs uppercase tracking-wide text-muted-foreground">Título</span>
            <input
              type="text"
              required
              maxLength={200}
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="Ex.: O dia em que recomecei"
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-white placeholder:text-muted-foreground focus:border-primary focus:outline-none"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs uppercase tracking-wide text-muted-foreground">
              O que quero registrar
            </span>
            <textarea
              rows={4}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Descreva o momento, o que aprendi ou o padrão que percebi…"
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-white placeholder:text-muted-foreground focus:border-primary focus:outline-none"
            />
          </label>

          <div className="flex gap-3 pt-1">
            <button
              onClick={() =>
                saveMutation.mutate({
                  ...(editingId ? { id: editingId } : {}),
                  eventDate: form.eventDate,
                  title: form.title,
                  description: form.description,
                  category: form.category,
                })
              }
              disabled={!canSave}
              className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary-glow disabled:opacity-50"
            >
              {saveMutation.isPending ? "Salvando…" : editingId ? "Atualizar" : "Salvar registro"}
            </button>
            <button
              onClick={resetForm}
              className="rounded-lg border border-border px-4 py-2 text-sm text-muted-foreground hover:text-white"
            >
              Cancelar
            </button>
          </div>
        </section>
      )}

      {/* Timeline */}
      <section>
        {isLoading && (
          <p className="text-sm text-muted-foreground">Carregando sua história…</p>
        )}

        {!isLoading && entries.length === 0 && !formOpen && (
          <div className="rounded-xl border border-border bg-card p-10 text-center">
            <Compass className="mx-auto h-10 w-10 text-primary/60" />
            <p className="mt-4 text-sm text-white/90">Sua linha do tempo ainda está vazia.</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Registre o primeiro momento importante da sua jornada.
            </p>
          </div>
        )}

        {entries.length > 0 && (
          <ol className="relative ml-4 space-y-6 border-l border-border/70 pl-6">
            {entries.map((entry) => (
              <li key={entry.id} className="relative">
                <span className="absolute -left-[31px] top-1.5 h-3 w-3 rounded-full border-2 border-primary bg-background" />
                <div className="rounded-xl border border-border bg-card p-5 transition hover:border-primary/40">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      {entry.eventDate && (
                        <p className="text-xs font-semibold uppercase tracking-wide text-primary">
                          {new Date(`${entry.eventDate}T12:00:00`).toLocaleDateString("pt-BR", {
                            day: "2-digit",
                            month: "long",
                            year: "numeric",
                          })}
                        </p>
                      )}
                      <h3 className="mt-0.5 font-display text-base font-bold text-white">
                        {entry.title}
                      </h3>
                      {entry.category && (
                        <span className="mt-1 inline-block rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-bold uppercase text-primary">
                          {CATEGORY_LABELS[entry.category]}
                        </span>
                      )}
                    </div>
                    <div className="flex gap-3 text-xs">
                      <button
                        onClick={() => startEdit(entry)}
                        className="inline-flex items-center gap-1 text-muted-foreground hover:text-white"
                        aria-label={`Editar ${entry.title}`}
                      >
                        <Pencil className="h-3.5 w-3.5" /> Editar
                      </button>
                      <button
                        onClick={() => deleteMutation.mutate(entry.id)}
                        className="inline-flex items-center gap-1 text-red-400 hover:text-red-300"
                        aria-label={`Excluir ${entry.title}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Excluir
                      </button>
                    </div>
                  </div>
                  {entry.description && (
                    <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-white/85">
                      {entry.description}
                    </p>
                  )}
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
