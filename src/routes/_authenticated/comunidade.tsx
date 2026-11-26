import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  listCommunityPostsFn,
  createCommunityPostFn,
  deleteCommunityPostFn,
  toggleCommunityLikeFn,
  listCommunityCommentsFn,
  createCommunityCommentFn,
  reportCommunityContentFn,
  CATEGORIES,
  type FeedPost,
} from "@/lib/essentra-community.functions";
import { meta } from "@/components/vyron/meta";
import { useAccount } from "@/components/vyron/AuthProvider";
import { Heart, MessageCircle, Trash2, Flag, Send, ShieldCheck, X } from "lucide-react";

export const Route = createFileRoute("/_authenticated/comunidade")({
  head: () => meta("Comunidade", "Conecte-se com outras mulheres na caminhada ESSENTRA."),
  component: ComunidadePage,
});

const CATEGORY_LABELS: Record<string, string> = {
  geral: "Geral",
  vitorias: "Vitórias",
  reflexoes: "Reflexões",
  duvidas: "Dúvidas",
  oracao: "Oração",
};

function timeAgo(iso: string): string {
  const diff = Date.now() - Date.parse(iso);
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return "agora";
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} d`;
  return new Date(iso).toLocaleDateString("pt-BR");
}

function ComunidadePage() {
  const { account } = useAccount();
  const queryClient = useQueryClient();
  const [category, setCategory] = useState<string>("todas");
  const [composerOpen, setComposerOpen] = useState(false);
  const [newPost, setNewPost] = useState({ title: "", body: "", category: "geral" });
  const [openComments, setOpenComments] = useState<string | null>(null);
  const [commentText, setCommentText] = useState("");
  const [reporting, setReporting] = useState<{ type: "post" | "comment"; id: string } | null>(null);
  const [reportReason, setReportReason] = useState("");

  const feed = useQuery({
    queryKey: ["community-feed", category],
    queryFn: () =>
      listCommunityPostsFn({
        data: { limit: 30, ...(category !== "todas" ? { category } : {}) },
      }),
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["community-feed"] });
  };

  const createPost = useMutation({
    mutationFn: (input: { title: string; body: string; category: string }) =>
      createCommunityPostFn({ data: input }),
    onSuccess: () => {
      invalidate();
      setComposerOpen(false);
      setNewPost({ title: "", body: "", category: "geral" });
    },
  });

  const removePost = useMutation({
    mutationFn: (id: string) => deleteCommunityPostFn({ data: { id } }),
    onSuccess: invalidate,
  });

  const toggleLike = useMutation({
    mutationFn: (postId: string) => toggleCommunityLikeFn({ data: { postId } }),
    onSuccess: invalidate,
  });

  const comments = useQuery({
    queryKey: ["community-comments", openComments],
    enabled: !!openComments,
    queryFn: () => listCommunityCommentsFn({ data: { postId: openComments! } }),
  });

  const addComment = useMutation({
    mutationFn: (body: string) =>
      createCommunityCommentFn({ data: { postId: openComments!, body } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["community-comments", openComments] });
      invalidate();
      setCommentText("");
    },
  });

  const report = useMutation({
    mutationFn: (input: { targetType: "post" | "comment"; targetId: string; reason: string }) =>
      reportCommunityContentFn({ data: input }),
    onSuccess: () => {
      setReporting(null);
      setReportReason("");
    },
  });

  const posts: FeedPost[] = feed.data?.ok ? feed.data.data : [];
  const commentList = comments.data?.ok ? comments.data.data : [];

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold text-white">Comunidade Essentra</h1>
          <p className="mt-2 max-w-xl text-sm text-muted-foreground">
            Um espaço acolhedor para caminhar junto. Trate cada mulher com o respeito que você
            gostaria de receber.
          </p>
        </div>
        {!composerOpen && (
          <button
            onClick={() => setComposerOpen(true)}
            className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary-glow"
          >
            Publicar
          </button>
        )}
      </header>

      <div className="flex items-start gap-2 rounded-xl border border-primary/25 bg-primary/5 p-3">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
        <p className="text-xs text-muted-foreground">
          Seus registros do Diário Emocional e conversas com a EVA são{" "}
          <strong className="text-white/80">sempre privados</strong> — nada é compartilhado aqui.
          Conteúdo inadequado pode ser denunciado e será moderado.
        </p>
      </div>

      {/* Composer */}
      {composerOpen && (
        <section className="space-y-3 rounded-xl border border-border bg-card p-5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold text-white">Nova publicação</h2>
            <button
              onClick={() => setComposerOpen(false)}
              aria-label="Fechar"
              className="text-muted-foreground hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <input
            type="text"
            maxLength={200}
            placeholder="Sobre o que você quer falar?"
            value={newPost.title}
            onChange={(e) => setNewPost({ ...newPost, title: e.target.value })}
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-white placeholder:text-muted-foreground focus:border-primary focus:outline-none"
          />
          <textarea
            rows={4}
            maxLength={20000}
            placeholder="Escreva com o coração…"
            value={newPost.body}
            onChange={(e) => setNewPost({ ...newPost, body: e.target.value })}
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-white placeholder:text-muted-foreground focus:border-primary focus:outline-none"
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <select
              value={newPost.category}
              onChange={(e) => setNewPost({ ...newPost, category: e.target.value })}
              className="rounded-lg border border-border bg-background px-3 py-1.5 text-xs text-white focus:border-primary focus:outline-none"
              aria-label="Categoria"
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_LABELS[c] ?? c}
                </option>
              ))}
            </select>
            <button
              onClick={() => createPost.mutate(newPost)}
              disabled={!newPost.title.trim() || !newPost.body.trim() || createPost.isPending}
              className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary-glow disabled:opacity-50"
            >
              {createPost.isPending ? "Publicando…" : "Publicar"}
            </button>
          </div>
        </section>
      )}

      {/* Category filter */}
      <div className="flex gap-2 overflow-x-auto pb-1">
        {["todas", ...CATEGORIES].map((c) => (
          <button
            key={c}
            onClick={() => setCategory(c)}
            className={`whitespace-nowrap rounded-full border px-4 py-1.5 text-xs font-semibold transition ${
              category === c
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border text-muted-foreground hover:text-white"
            }`}
          >
            {c === "todas" ? "Todas" : (CATEGORY_LABELS[c] ?? c)}
          </button>
        ))}
      </div>

      {/* Feed */}
      {feed.isLoading && (
        <p className="text-sm text-muted-foreground">Carregando publicações…</p>
      )}

      {!feed.isLoading && posts.length === 0 && (
        <div className="rounded-xl border border-border bg-card p-10 text-center">
          <p className="text-sm text-white/90">Nenhuma publicação por aqui ainda.</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Seja a primeira a compartilhar algo com a comunidade.
          </p>
        </div>
      )}

      <div className="space-y-4">
        {posts.map((post) => (
          <article
            key={post.id}
            className={`rounded-xl border bg-card p-5 ${
              post.pinned || post.isOfficial ? "border-primary/40" : "border-border"
            }`}
          >
            {(post.pinned || post.isOfficial) && (
              <span className="mb-2 inline-block rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-bold uppercase text-primary">
                {post.isOfficial ? "Comunicado oficial" : "Fixado"}
              </span>
            )}
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary-deep text-xs font-bold text-primary-glow">
                  {post.authorName.slice(0, 1).toUpperCase()}
                </div>
                <div>
                  <p className="text-sm font-semibold text-white">{post.authorName}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {timeAgo(post.createdAt)} · {CATEGORY_LABELS[post.category] ?? post.category}
                  </p>
                </div>
              </div>
              {(post.authorId === account?.id || account?.roles.includes("admin")) && (
                <button
                  onClick={() => removePost.mutate(post.id)}
                  aria-label="Excluir publicação"
                  className="text-muted-foreground hover:text-red-400"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>

            <h3 className="mt-3 font-display text-base font-bold text-white">{post.title}</h3>
            <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-white/85">{post.body}</p>

            <div className="mt-4 flex items-center gap-5 border-t border-border pt-3">
              <button
                onClick={() => toggleLike.mutate(post.id)}
                className={`inline-flex items-center gap-1.5 text-xs font-semibold transition ${
                  post.likedByMe ? "text-primary" : "text-muted-foreground hover:text-white"
                }`}
                aria-pressed={post.likedByMe}
              >
                <Heart className={`h-4 w-4 ${post.likedByMe ? "fill-current" : ""}`} />
                {post.likeCount}
              </button>
              <button
                onClick={() => setOpenComments(openComments === post.id ? null : post.id)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-white"
                aria-expanded={openComments === post.id}
              >
                <MessageCircle className="h-4 w-4" />
                {post.commentCount}
              </button>
              <button
                onClick={() => setReporting({ type: "post", id: post.id })}
                className="ml-auto inline-flex items-center gap-1 text-[11px] text-muted-foreground/60 hover:text-red-400"
              >
                <Flag className="h-3 w-3" /> Denunciar
              </button>
            </div>

            {/* Comments */}
            {openComments === post.id && (
              <div className="mt-4 space-y-3 border-t border-border pt-4">
                {comments.isLoading && (
                  <p className="text-xs text-muted-foreground">Carregando comentários…</p>
                )}
                {commentList.map((c) => (
                  <div key={c.id} className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-white">
                        {c.authorName}
                        <span className="ml-2 font-normal text-muted-foreground">
                          {timeAgo(c.createdAt)}
                        </span>
                      </p>
                      <p className="mt-0.5 whitespace-pre-wrap text-sm text-white/85">{c.body}</p>
                    </div>
                    <button
                      onClick={() => setReporting({ type: "comment", id: c.id })}
                      aria-label="Denunciar comentário"
                      className="text-muted-foreground/50 hover:text-red-400"
                    >
                      <Flag className="h-3 w-3" />
                    </button>
                  </div>
                ))}
                <form
                  className="flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (commentText.trim()) addComment.mutate(commentText.trim());
                  }}
                >
                  <input
                    type="text"
                    maxLength={5000}
                    placeholder="Escreva um comentário…"
                    value={commentText}
                    onChange={(e) => setCommentText(e.target.value)}
                    className="flex-1 rounded-full border border-border bg-background px-4 py-2 text-sm text-white placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={!commentText.trim() || addComment.isPending}
                    aria-label="Enviar comentário"
                    className="rounded-full bg-primary px-3 text-primary-foreground disabled:opacity-50"
                  >
                    <Send className="h-4 w-4" />
                  </button>
                </form>
              </div>
            )}
          </article>
        ))}
      </div>

      {/* Report dialog */}
      {reporting && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-sm space-y-4 rounded-xl border border-border bg-card p-5">
            <h3 className="font-display text-lg font-bold text-white">Denunciar conteúdo</h3>
            <p className="text-xs text-muted-foreground">
              Conte o motivo da denúncia. Nossa equipe vai revisar com cuidado.
            </p>
            <textarea
              rows={3}
              maxLength={1000}
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              placeholder="Motivo da denúncia…"
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-white placeholder:text-muted-foreground focus:border-primary focus:outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setReporting(null)}
                className="rounded-lg border border-border px-4 py-2 text-sm text-muted-foreground hover:text-white"
              >
                Cancelar
              </button>
              <button
                onClick={() =>
                  reportReason.trim() &&
                  report.mutate({ targetType: reporting.type, targetId: reporting.id, reason: reportReason.trim() })
                }
                disabled={!reportReason.trim() || report.isPending}
                className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
              >
                {report.isPending ? "Enviando…" : "Denunciar"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
