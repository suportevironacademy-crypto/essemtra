import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import {
  getAppearanceFn,
  saveAppearanceFn,
} from "@/lib/essentra.functions";
import { meta } from "@/components/vyron/meta";
import { AppShell, Page } from "@/components/vyron/AppShell";
import { PageHead, Panel } from "@/components/vyron/ui";
import { ImageUp, Save, Sparkles } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/_authenticated/admin/aparencia")({
  head: () => meta("Admin · Aparência", "Imagens institucionais da plataforma ESSENTRA."),
  component: AdminAppearancePage,
});

type ImageField = "lionCardUrl" | "heroBannerUrl";

const FIELD_LABELS: Record<ImageField, { title: string; hint: string }> = {
  lionCardUrl: {
    title: "Imagem do card institucional (leão)",
    hint: "Aparece no fim da barra lateral da aluna. Ideal: retrato em luz vermelha, 512×640.",
  },
  heroBannerUrl: {
    title: "Imagem do banner principal (dashboard)",
    hint: "Fundo cinematográfico do hero em /inicio. Ideal: 1600×600, cena emocional.",
  },
};

function ImageUploader({
  label,
  hint,
  value,
  onChange,
}: {
  label: string;
  hint: string;
  value: string | null;
  onChange: (url: string | null) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function handleFile(file: File) {
    setError("");
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024) {
      setError("Use JPG, PNG ou WebP de até 5 MB.");
      return;
    }
    setBusy(true);
    try {
      const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
      const path = `${crypto.randomUUID()}.${ext}`;
      const { error: uploadError } = await supabase.storage
        .from("essentra-media")
        .upload(path, file, { contentType: file.type });
      if (uploadError) throw uploadError;
      const { data: publicUrl } = supabase.storage.from("essentra-media").getPublicUrl(path);
      onChange(publicUrl.publicUrl);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Falha no upload.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-xl border border-border bg-background p-4">
      <p className="text-sm font-semibold text-white">{label}</p>
      <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        {value && (
          <img
            src={value}
            alt={label}
            className="h-20 w-32 rounded-lg border border-border object-cover"
          />
        )}
        <input
          ref={inputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void handleFile(file);
            event.target.value = "";
          }}
        />
        <button
          onClick={() => inputRef.current?.click()}
          disabled={busy}
          className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-xs font-semibold text-white transition hover:border-primary disabled:opacity-50"
        >
          <ImageUp className="h-4 w-4" />
          {busy ? "Enviando…" : value ? "Trocar imagem" : "Enviar imagem"}
        </button>
        {value && (
          <button
            onClick={() => onChange(null)}
            className="text-xs text-red-400 hover:text-red-300"
          >
            Remover
          </button>
        )}
      </div>
      {error && <p className="mt-2 text-xs text-red-400">{error}</p>}
    </div>
  );
}

function AdminAppearancePage() {
  const queryClient = useQueryClient();
  const appearance = useQuery({
    queryKey: ["essentra-appearance"],
    queryFn: () => getAppearanceFn({ data: {} }),
  });

  const [lionCardUrl, setLionCardUrl] = useState<string | null>(null);
  const [heroBannerUrl, setHeroBannerUrl] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [message, setMessage] = useState("");

  // Seed local state from server data once.
  if (!loaded && appearance.data?.ok) {
    setLionCardUrl(appearance.data.data.lionCardUrl);
    setHeroBannerUrl(appearance.data.data.heroBannerUrl);
    setLoaded(true);
  }

  const save = useMutation({
    mutationFn: () =>
      saveAppearanceFn({
        data: { lionCardUrl, heroBannerUrl, moduleCovers: appearance.data?.ok ? appearance.data.data.moduleCovers : {} },
      }),
    onSuccess: () => {
      setMessage("Aparência salva.");
      queryClient.invalidateQueries({ queryKey: ["essentra-appearance"] });
    },
    onError: () => setMessage("Não foi possível salvar. Verifique se sua conta é admin."),
  });

  return (
    <AppShell role="admin">
      <Page>
        <PageHead
          title="Aparência"
          sub="Imagens institucionais da ESSENTRA — card do leão, banner do dashboard e capas dos módulos."
        >
          <button
            onClick={() => save.mutate()}
            disabled={save.isPending}
            className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary-glow disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            {save.isPending ? "Salvando…" : "Salvar alterações"}
          </button>
        </PageHead>

        {message && (
          <p role="status" className="rounded-lg border border-border bg-card px-4 py-2 text-sm">
            {message}
          </p>
        )}

        {appearance.isLoading && (
          <p className="text-sm text-muted-foreground">Carregando configurações…</p>
        )}

        <div className="grid gap-4 lg:grid-cols-2">
          {(Object.keys(FIELD_LABELS) as ImageField[]).map((field) => (
            <ImageUploader
              key={field}
              label={FIELD_LABELS[field].title}
              hint={FIELD_LABELS[field].hint}
              value={field === "lionCardUrl" ? lionCardUrl : heroBannerUrl}
              onChange={field === "lionCardUrl" ? setLionCardUrl : setHeroBannerUrl}
            />
          ))}
        </div>

        <Panel title="Capas dos módulos (Método RECOMEÇO)">
          <p className="mb-3 text-xs text-muted-foreground">
            As capas por módulo são cadastradas junto de cada módulo em
            <strong> Cursos → módulo → editar</strong>, usando o mesmo envio de imagem do
            essentra-media.
          </p>
          <div className="flex items-center gap-2 rounded-lg border border-primary/25 bg-primary/5 p-3 text-xs text-muted-foreground">
            <Sparkles className="h-4 w-4 shrink-0 text-primary" />
            Enquanto uma imagem não é enviada, a plataforma usa gradientes temáticos — nada
            aparece quebrado para as alunas.
          </div>
        </Panel>
      </Page>
    </AppShell>
  );
}
