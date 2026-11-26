import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  listDiaryEntriesFn,
  upsertDiaryEntryFn,
  deleteDiaryEntryFn,
} from "@/lib/essentra.functions";
import { meta } from "@/components/vyron/meta";

export const Route = createFileRoute("/_authenticated/diario")({
  head: () => meta("Diário Emocional", "Registre emoções, aprendizados e insights na ESSENTRA."),
  component: DiarioPage,
});

const MOODS = [
  "grata",
  "calma",
  "esperançosa",
  "reflexiva",
  "triste",
  "ansiosa",
  "raiva",
  "cansada",
] as const;

function DiarioPage() {
  const queryClient = useQueryClient();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState({
    entryDate: new Date().toISOString().slice(0, 10),
    mood: "" as string,
    thoughts: "",
    events: "",
    reflections: "",
    learnings: "",
    goals: null as string[] | null,
  });

  const { data, isLoading } = useQuery({
    queryKey: ["diary-entries"],
    queryFn: () => listDiaryEntriesFn({ data: { limit: 50 } }),
  });

  const saveMutation = useMutation({
    mutationFn: (input: typeof form & { id?: string }) =>
      upsertDiaryEntryFn({
        data: {
          ...input,
          mood: input.mood === "" ? null : (input.mood as (typeof MOODS)[number]),
        },
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["diary-entries"] });
      resetForm();
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteDiaryEntryFn({ data: { id } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["diary-entries"] }),
  });

  const entries = data?.ok ? data.data : [];

  function resetForm() {
    setEditingId(null);
    setForm({
      entryDate: new Date().toISOString().slice(0, 10),
      mood: "",
      thoughts: "",
      events: "",
      reflections: "",
      learnings: "",
      goals: null,
    });
  }

  function startEdit(entry: (typeof entries)[number]) {
    setEditingId(entry.id);
    setForm({
      entryDate: entry.entryDate,
      mood: entry.mood ?? "",
      thoughts: entry.thoughts ?? "",
      events: entry.events ?? "",
      reflections: entry.reflections ?? "",
      learnings: entry.learnings ?? "",
      goals: entry.goals ?? null,
    });
  }

  return (
    <div className="mx-auto max-w-5xl space-y-8 p-6">
      <header>
        <h1 className="font-display text-3xl font-bold text-white">Diário Emocional</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Registre suas emoções, aprendizados e insights diários. Tudo fica privado entre você e sua jornada.
        </p>
      </header>

      {/* Formulário */}
      <section className="rounded-xl border border-border bg-card p-6 space-y-4">
        <h2 className="font-display text-lg font-semibold text-white">
          {editingId ? "Editar registro" : "Novo registro"}
        </h2>

        <div className="grid gap-4 md:grid-cols-2">
          <label className="space-y-1">
            <span className="text-xs uppercase tracking-wide text-muted-foreground">Data</span>
            <input
              type="date"
              value={form.entryDate}
              onChange={(e) => setForm({ ...form, entryDate: e.target.value })}
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-white focus:border-primary focus:outline-none"
            />
          </label>

          <label className="space-y-1">
            <span className="text-xs uppercase tracking-wide text-muted-foreground">Como estou me sentindo?</span>
            <select
              value={form.mood}
              onChange={(e) => setForm({ ...form, mood: e.target.value })}
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-white focus:border-primary focus:outline-none"
            >
              <option value="">Selecione...</option>
              {MOODS.map((m) => (
                <option key={m} value={m}>
                  {m.charAt(0).toUpperCase() + m.slice(1)}
                </option>
              ))}
            </select>
          </label>
        </div>

        <label className="block space-y-1">
          <span className="text-xs uppercase tracking-wide text-muted-foreground">Pensamentos</span>
          <textarea
            rows={3}
            value={form.thoughts}
            onChange={(e) => setForm({ ...form, thoughts: e.target.value })}
            placeholder="O que está passando pela sua mente?"
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-white placeholder:text-muted-foreground focus:border-primary focus:outline-none"
          />
        </label>

        <label className="block space-y-1">
          <span className="text-xs uppercase tracking-wide text-muted-foreground">Eventos do dia</span>
          <textarea
            rows={2}
            value={form.events}
            onChange={(e) => setForm({ ...form, events: e.target.value })}
            placeholder="O que aconteceu hoje?"
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-white placeholder:text-muted-foreground focus:border-primary focus:outline-none"
          />
        </label>

        <div className="grid gap-4 md:grid-cols-2">
          <label className="space-y-1">
            <span className="text-xs uppercase tracking-wide text-muted-foreground">Reflexões</span>
            <textarea
              rows={2}
              value={form.reflections}
              onChange={(e) => setForm({ ...form, reflections: e.target.value })}
              placeholder="O que isso significa para mim?"
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-white placeholder:text-muted-foreground focus:border-primary focus:outline-none"
            />
          </label>

          <label className="space-y-1">
            <span className="text-xs uppercase tracking-wide text-muted-foreground">Aprendizados</span>
            <textarea
              rows={2}
              value={form.learnings}
              onChange={(e) => setForm({ ...form, learnings: e.target.value })}
              placeholder="O que aprendi hoje?"
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-white placeholder:text-muted-foreground focus:border-primary focus:outline-none"
            />
          </label>
        </div>

        <div className="flex gap-3 pt-2">
          <button
            onClick={() => saveMutation.mutate(form)}
            disabled={saveMutation.isPending || !form.entryDate}
            className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary-glow disabled:opacity-50"
          >
            {saveMutation.isPending ? "Salvando..." : editingId ? "Atualizar" : "Salvar registro"}
          </button>
          {editingId && (
            <button
              onClick={resetForm}
              className="rounded-lg border border-border px-4 py-2 text-sm text-muted-foreground hover:text-white"
            >
              Cancelar
            </button>
          )}
        </div>
      </section>

      {/* Lista de registros */}
      <section className="space-y-4">
        <h2 className="font-display text-xl font-semibold text-white">Meus registros</h2>

        {isLoading && (
          <p className="text-sm text-muted-foreground">Carregando registros...</p>
        )}

        {!isLoading && entries.length === 0 && (
          <div className="rounded-xl border border-border bg-card p-8 text-center text-muted-foreground">
            Nenhum registro ainda. Comece registrando como você está se sentindo hoje.
          </div>
        )}

        {entries.map((entry) => (
          <div
            key={entry.id}
            className="rounded-xl border border-border bg-card p-5 space-y-2 transition hover:border-primary/40"
          >
            <div className="flex items-start justify-between">
              <div>
                <p className="text-sm font-semibold text-white">{entry.entryDate}</p>
                {entry.mood && (
                  <span className="mt-1 inline-block rounded-full bg-primary/20 px-2 py-0.5 text-xs font-medium text-primary">
                    {entry.mood.charAt(0).toUpperCase() + entry.mood.slice(1)}
                  </span>
                )}
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => startEdit(entry)}
                  className="text-xs text-muted-foreground hover:text-white"
                >
                  Editar
                </button>
                <button
                  onClick={() => deleteMutation.mutate(entry.id)}
                  className="text-xs text-red-400 hover:text-red-300"
                >
                  Excluir
                </button>
              </div>
            </div>
            {entry.thoughts && <p className="text-sm text-white/90">{entry.thoughts}</p>}
            {entry.events && (
              <p className="text-xs text-muted-foreground">
                <span className="font-medium text-white/70">Eventos:</span> {entry.events}
              </p>
            )}
            {entry.reflections && (
              <p className="text-xs text-muted-foreground">
                <span className="font-medium text-white/70">Reflexões:</span> {entry.reflections}
              </p>
            )}
            {entry.learnings && (
              <p className="text-xs text-muted-foreground">
                <span className="font-medium text-white/70">Aprendizados:</span> {entry.learnings}
              </p>
            )}
          </div>
        ))}
      </section>
    </div>
  );
}