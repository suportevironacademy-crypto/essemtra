import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import {
  listEvaConversationsFn,
  getEvaConversationFn,
  deleteEvaConversationFn,
  sendEvaMessageFn,
} from "@/lib/essentra-eva.functions";
import { meta } from "@/components/vyron/meta";
import { useAccount } from "@/components/vyron/AuthProvider";
import {
  Brain,
  Send,
  Plus,
  Trash2,
  LoaderCircle,
  Phone,
  ShieldAlert,
  PanelLeftOpen,
  X,
} from "lucide-react";

export const Route = createFileRoute("/_authenticated/eva")({
  head: () => meta("EVA", "Sua Assistente Emocional com IA na ESSENTRA."),
  component: EvaPage,
});

type EvaMessage = { id: string; role: "user" | "eva"; content: string; createdAt: string };

const SUGGESTIONS = [
  "Como posso começar minha jornada de reconstrução?",
  "Estou com dificuldade em perdoar a mim mesma. O que faço?",
  "Sugira um exercício de reflexão para hoje.",
  "Quais aulas são melhores para quem acabou de terminar um relacionamento?",
];

function EvaPage() {
  const { account } = useAccount();
  const queryClient = useQueryClient();
  const [activeId, setActiveId] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [optimistic, setOptimistic] = useState<EvaMessage[]>([]);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const conversations = useQuery({
    queryKey: ["eva-conversations"],
    queryFn: () => listEvaConversationsFn({ data: {} }),
  });

  const messages = useQuery({
    queryKey: ["eva-messages", activeId],
    enabled: !!activeId,
    queryFn: () => getEvaConversationFn({ data: { conversationId: activeId! } }),
  });

  const send = useMutation({
    mutationFn: (input: { conversationId: string | null; text: string }) =>
      sendEvaMessageFn({ data: input }),
    onSuccess: (result) => {
      if (result.ok) {
        queryClient.invalidateQueries({ queryKey: ["eva-messages", result.data.conversationId] });
        queryClient.invalidateQueries({ queryKey: ["eva-conversations"] });
        if (!activeId) setActiveId(result.data.conversationId ?? null);
      }
      setOptimistic([]);
    },
    onError: () => setOptimistic([]),
  });

  const removeConversation = useMutation({
    mutationFn: (conversationId: string) =>
      deleteEvaConversationFn({ data: { conversationId } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["eva-conversations"] });
      setActiveId(null);
    },
  });

  const conversationList = conversations.data?.ok ? conversations.data.data : [];
  const messageList: EvaMessage[] = messages.data?.ok ? messages.data.data : [];
  const allMessages = [...messageList, ...optimistic];
  const busy = send.isPending;
  const lastResult = send.data;
  const crisis = lastResult?.ok && lastResult.data.crisis;

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [allMessages.length, busy]);

  function submit(value: string) {
    const clean = value.trim();
    if (!clean || busy) return;
    setText("");
    setOptimistic([
      {
        id: "optimistic-user",
        role: "user",
        content: clean,
        createdAt: new Date().toISOString(),
      },
      {
        id: "optimistic-eva",
        role: "eva",
        content: "…",
        createdAt: new Date().toISOString(),
      },
    ]);
    send.mutate({ conversationId: activeId, text: clean });
  }

  return (
    <div className="mx-auto flex h-[calc(100dvh-72px)] max-w-6xl gap-4 p-4 sm:p-6">
      {/* Sidebar de conversas */}
      <aside
        className={`${
          sidebarOpen ? "fixed inset-0 z-40 bg-background p-4" : "hidden"
        } w-full shrink-0 flex-col rounded-xl border border-border bg-card lg:static lg:flex lg:w-64`}
      >
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
            Conversas
          </h2>
          <button
            onClick={() => setSidebarOpen(false)}
            aria-label="Fechar conversas"
            className="text-muted-foreground hover:text-white lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <button
          onClick={() => {
            setActiveId(null);
            setSidebarOpen(false);
          }}
          className="mb-2 inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-xs font-semibold text-white transition hover:border-primary"
        >
          <Plus className="h-3.5 w-3.5" /> Nova conversa
        </button>
        <div className="flex-1 space-y-1 overflow-y-auto">
          {conversationList.map((conversation) => (
            <div
              key={conversation.id}
              className={`group flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs transition ${
                activeId === conversation.id
                  ? "bg-primary/15 text-white"
                  : "text-muted-foreground hover:bg-white/5"
              }`}
            >
              <button
                onClick={() => {
                  setActiveId(conversation.id);
                  setSidebarOpen(false);
                }}
                className="min-w-0 flex-1 truncate text-left"
              >
                {conversation.title ?? "Conversa"}
              </button>
              <button
                onClick={() => removeConversation.mutate(conversation.id)}
                aria-label="Excluir conversa"
                className="opacity-0 transition group-hover:opacity-100 hover:text-red-400"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          ))}
          {conversationList.length === 0 && (
            <p className="px-2 py-4 text-[11px] leading-5 text-muted-foreground">
              Suas conversas com a EVA aparecem aqui. Elas são privadas.
            </p>
          )}
        </div>
        <div className="mt-3 border-t border-border pt-3">
          <p className="text-[10px] leading-4 text-muted-foreground">
            Em crise? <strong className="text-primary">CVV 188</strong> — gratuito, 24h.
          </p>
        </div>
      </aside>

      {/* Área principal do chat */}
      <div className="flex min-w-0 flex-1 flex-col rounded-xl border border-border bg-card">
        <header className="flex items-center gap-3 border-b border-border px-4 py-3">
          <button
            onClick={() => setSidebarOpen(true)}
            aria-label="Abrir conversas"
            className="text-muted-foreground hover:text-white lg:hidden"
          >
            <PanelLeftOpen className="h-5 w-5" />
          </button>
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/20">
            <Brain className="h-5 w-5 text-primary" />
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="font-display text-base font-bold text-white">EVA</h1>
            <p className="truncate text-[11px] text-muted-foreground">
              Sua Assistente Emocional com IA
            </p>
          </div>
        </header>

        {/* Mensagens */}
        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-6">
          {allMessages.length === 0 && (
            <div className="mx-auto max-w-md space-y-5 py-8 text-center">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-primary/15">
                <Brain className="h-8 w-8 text-primary" />
              </div>
              <div>
                <p className="font-display text-lg font-bold text-white">
                  Olá, {account?.profile.display_name?.split(" ")[0] ?? "tudo bem?"}
                </p>
                <p className="mt-1 text-xs leading-5 text-muted-foreground">
                  Tire dúvidas, receba reflexões, exercícios personalizados e orientação da sua
                  jornada.
                </p>
              </div>
              <div className="space-y-2">
                {SUGGESTIONS.map((suggestion) => (
                  <button
                    key={suggestion}
                    onClick={() => submit(suggestion)}
                    className="w-full rounded-xl border border-border px-4 py-2.5 text-left text-xs text-white/85 transition hover:border-primary hover:bg-primary/5"
                  >
                    {suggestion}
                  </button>
                ))}
              </div>
              <p className="text-[10px] leading-4 text-muted-foreground">
                A EVA oferece orientação educacional. Ela não faz diagnóstico nem substitui
                profissionais de saúde mental.
              </p>
            </div>
          )}

          {allMessages.map((message) => (
            <div
              key={message.id}
              className={`flex ${message.role === "user" ? "justify-end" : "justify-start"}`}
            >
              <div
                className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-4 py-2.5 text-sm leading-6 ${
                  message.role === "user"
                    ? "rounded-br-sm bg-primary text-primary-foreground"
                    : "rounded-bl-sm border border-border bg-background text-white/90"
                }`}
              >
                {message.content}
              </div>
            </div>
          ))}

          {crisis && (
            <div className="mx-auto flex max-w-md items-start gap-2 rounded-xl border border-primary/40 bg-primary/10 p-3">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              <p className="text-xs leading-5 text-white/90">
                Se você estiver em risco, <strong>ligue 188 (CVV)</strong> agora — gratuito, 24h —
                ou procure a emergência mais próxima. Você importa.
              </p>
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        {/* Entrada */}
        <form
          className="flex gap-2 border-t border-border p-3"
          onSubmit={(event) => {
            event.preventDefault();
            submit(text);
          }}
        >
          <input
            type="text"
            maxLength={4000}
            placeholder="Escreva para a EVA…"
            value={text}
            onChange={(event) => setText(event.target.value)}
            className="flex-1 rounded-full border border-border bg-background px-4 py-2.5 text-sm text-white placeholder:text-muted-foreground focus:border-primary focus:outline-none"
          />
          <button
            type="submit"
            disabled={!text.trim() || busy}
            aria-label="Enviar mensagem"
            className="rounded-full bg-primary px-4 text-primary-foreground transition hover:bg-primary-glow disabled:opacity-50"
          >
            {busy ? (
              <LoaderCircle className="h-4 w-4 animate-spin" />
            ) : (
              <Send className="h-4 w-4" />
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
