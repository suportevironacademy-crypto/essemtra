import { useCallback, useEffect, useRef, useState } from "react";
import { AppShell } from "../AppShell";
import type { Role } from "../AppShell";
import { useAccount } from "../AuthProvider";
import { PageHead, Panel } from "../ui";
import { Button } from "@/components/ui/button";
import {
  createSupportConversationFn,
  getSupportConversationFn,
  sendSupportMessageFn,
  createSupportTicketFn,
  listSupportConversationsFn,
  searchHelpFn,
  getHelpArticleFn,
  getStudentContextFn,
} from "@/lib/support.functions";
import type { AiScope } from "@/lib/ai/contracts";
import type {
  HelpArticle,
  SupportConversation,
  SupportMessage,
  SupportTicket,
} from "@/lib/support/contracts";
import { contextSectionNameSchema, supportFactSchema } from "@/lib/support/contracts";
import { AiJobStatus } from "./AiJobStatus";
import { SupportFacts, SupportMessageView } from "./SupportFacts";
type Props = {
  role?: Role;
  conversationId?: string;
  scope?: AiScope;
  helpId?: string;
  onConversation?: (id: string) => void;
  onNewConversation?: () => void;
};
const emptyScope: AiScope = { lessonIds: [] };
export function PlatformAssistant(props: Props) {
  const { account, loading } = useAccount();
  if (loading) return <p role="status">Carregando conta…</p>;
  if (!account) return <p role="alert">Entre na sua conta.</p>;
  const role =
    props.role && account.roles.includes(props.role)
      ? props.role
      : account.roles.includes("admin")
        ? "admin"
        : account.roles.includes("professor")
          ? "professor"
          : "aluno";
  return (
    <AppShell role={role}>
      <AssistantBody
        key={[
          account.id,
          props.conversationId ?? "",
          props.scope?.courseId ?? "",
          props.scope?.lessonIds.join(",") ?? "",
        ].join(":")}
        {...props}
      />
    </AppShell>
  );
}
function AssistantBody({
  conversationId,
  scope = emptyScope,
  helpId,
  onConversation,
  onNewConversation,
}: Props) {
  const [id, setId] = useState(conversationId ?? ""),
    [messages, setMessages] = useState<SupportMessage[]>([]),
    [conversations, setConversations] = useState<SupportConversation[]>([]),
    [nextCursor, setNextCursor] = useState<string | null>(null),
    [nextBefore, setNextBefore] = useState<number | null>(null);
  const [text, setText] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(false),
    [jobs, setJobs] = useState<string[]>([]);
  const [handoff, setHandoff] = useState(false),
    [subject, setSubject] = useState(""),
    [selected, setSelected] = useState<string[]>([]),
    [ticket, setTicket] = useState<SupportTicket | null>(null),
    [confirming, setConfirming] = useState(false);
  const [articles, setArticles] = useState<HelpArticle[]>([]),
    [helpQuery, setHelpQuery] = useState(""),
    [facts, setFacts] = useState<SupportMessage["facts"]>([]);
  const lifetime = useRef(0),
    sendKey = useRef<{ id: string; text: string; key: string } | null>(null),
    ticketKey = useRef<string | null>(null);
  useEffect(() => {
    lifetime.current++;
    return () => {
      lifetime.current++;
    };
  }, []);
  const load = useCallback(async (currentId: string, before?: number) => {
    const generation = lifetime.current;
    setLoading(true);
    setError("");
    try {
      const result = await getSupportConversationFn({
        data: { id: currentId, ...(before ? { before } : {}) },
      });
      if (generation !== lifetime.current) return;
      if (!result.ok) throw Error(result.message);
      setMessages((old) =>
        before
          ? [
              ...result.data.messages,
              ...old.filter((row) => !result.data.messages.some((item) => item.id === row.id)),
            ]
          : result.data.messages,
      );
      setNextBefore(result.data.nextBefore);
      if (!before) setJobs(result.data.jobs?.map((job) => job.id) ?? []);
    } catch (cause) {
      if (generation === lifetime.current)
        setError(cause instanceof Error ? cause.message : "Não foi possível carregar a conversa.");
    } finally {
      if (generation === lifetime.current) setLoading(false);
    }
  }, []);
  useEffect(() => {
    lifetime.current++;
    setId(conversationId ?? "");
    setMessages([]);
    setJobs([]);
    setTicket(null);
    setFacts([]);
    setHandoff(false);
    setBusy(false);
    setConfirming(false);
    sendKey.current = null;
    ticketKey.current = null;
    if (conversationId) void load(conversationId);
  }, [conversationId, load]);
  async function list(cursor?: string) {
    const generation = lifetime.current;
    try {
      const result = await listSupportConversationsFn({
        data: { limit: 20, ...(cursor ? { cursor } : {}) },
      });
      if (generation !== lifetime.current) return;
      if (!result.ok) throw Error(result.message);
      setConversations((old) =>
        cursor ? [...old, ...result.data.conversations] : result.data.conversations,
      );
      setNextCursor(result.data.nextCursor);
    } catch {
      if (generation === lifetime.current) setError("Não foi possível consultar suas conversas.");
    }
  }
  useEffect(() => {
    void list();
  }, []);
  useEffect(() => {
    if (!helpId) return;
    const generation = lifetime.current;
    void getHelpArticleFn({ data: { id: helpId } })
      .then((result) => {
        if (generation !== lifetime.current) return;
        if (result.ok) setArticles([result.data]);
        else setError(result.message);
      })
      .catch(() => {
        if (generation === lifetime.current) setError("Não foi possível consultar o artigo.");
      });
  }, [helpId]);
  async function ensureConversation() {
    if (id) return id;
    const result = await createSupportConversationFn({ data: scope });
    if (!result.ok) throw Error(result.message);
    setId(result.data.id);
    return result.data.id;
  }
  async function send() {
    const generation = lifetime.current;
    setBusy(true);
    setError("");
    try {
      const currentId = await ensureConversation();
      if (generation !== lifetime.current) return;
      if (
        !sendKey.current ||
        sendKey.current.id !== currentId ||
        sendKey.current.text !== text.trim()
      )
        sendKey.current = { id: currentId, text: text.trim(), key: crypto.randomUUID() };
      const result = await sendSupportMessageFn({
        data: {
          conversationId: currentId,
          text: sendKey.current.text,
          idempotencyKey: sendKey.current.key,
        },
      });
      if (generation !== lifetime.current) return;
      if (!result.ok) throw Error(result.message);
      setMessages((old) =>
        old.some((row) => row.id === result.data.message.id)
          ? old
          : [...old, result.data.message].sort((a, b) => a.sequence - b.sequence),
      );
      setJobs((old) => [...new Set([...old, result.data.job.id])]);
      setText("");
      sendKey.current = null;
      if (!conversationId) onConversation?.(currentId);
    } catch (cause) {
      if (generation === lifetime.current)
        setError(cause instanceof Error ? cause.message : "Envio não confirmado. Tente novamente.");
    } finally {
      if (generation === lifetime.current) setBusy(false);
    }
  }
  async function confirmTicket() {
    const generation = lifetime.current;
    setConfirming(true);
    setError("");
    try {
      const currentId = await ensureConversation();
      if (generation !== lifetime.current) return;
      ticketKey.current ??= crypto.randomUUID();
      const result = await createSupportTicketFn({
        data: {
          conversationId: currentId,
          subject,
          selectedMessageIds: selected,
          idempotencyKey: ticketKey.current,
        },
      });
      if (generation !== lifetime.current) return;
      if (!result.ok) throw Error(result.message);
      setTicket(result.data);
      setHandoff(false);
      ticketKey.current = null;
    } catch (cause) {
      if (generation === lifetime.current)
        setError(
          cause instanceof Error ? cause.message : "Chamado não confirmado. Tente novamente.",
        );
    } finally {
      if (generation === lifetime.current) setConfirming(false);
    }
  }
  const refresh = useCallback(() => {
    if (id) void load(id);
  }, [id, load]);
  async function officialHelp() {
    const generation = lifetime.current;
    setError("");
    try {
      const result = await searchHelpFn({ data: { query: helpQuery } });
      if (generation !== lifetime.current) return;
      if (!result.ok) throw Error(result.message);
      setArticles(result.data);
    } catch {
      if (generation === lifetime.current) setError("Não foi possível consultar a ajuda oficial.");
    }
  }
  async function ownContext() {
    const generation = lifetime.current;
    setError("");
    try {
      const result = await getStudentContextFn({ data: {} });
      if (generation !== lifetime.current) return;
      if (!result.ok) throw Error(result.message);
      setFacts(
        contextSectionNameSchema.options.map((section) =>
          supportFactSchema.parse({ section, value: result.data[section] }),
        ),
      );
    } catch {
      if (generation === lifetime.current) setError("Não foi possível consultar seus dados.");
    }
  }
  return (
    <div className="ai-support-page mx-auto max-w-6xl space-y-5 p-4 sm:p-6">
      <PageHead
        title="Assistente da plataforma"
        sub="Fontes oficiais, dados da sua conta e atendimento humano."
      >
        <Button variant="outline" onClick={refresh} disabled={!id || loading}>
          Atualizar conversa
        </Button>
        <Button
          variant="outline"
          onClick={() => {
            lifetime.current++;
            setId("");
            setMessages([]);
            setJobs([]);
            setText("");
            setTicket(null);
            setHandoff(false);
            ticketKey.current = null;
            sendKey.current = null;
            onNewConversation?.();
          }}
        >
          Nova conversa
        </Button>
      </PageHead>
      {error && (
        <p role="alert" className="rounded-lg border border-destructive/40 p-3 text-sm">
          {error}
        </p>
      )}
      {loading && <p role="status">Carregando conversa…</p>}
      <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,1fr)_280px]">
        <div className="min-w-0 space-y-4">
          <Panel title="Conversa">
            <div aria-live="polite" className="space-y-5">
              {nextBefore && (
                <Button variant="outline" onClick={() => void load(id, nextBefore)}>
                  Mensagens anteriores
                </Button>
              )}
              {!messages.length && !loading && (
                <p className="text-sm text-muted-foreground">
                  Descreva sua dúvida. O assistente informa quando não há dados suficientes.
                </p>
              )}
              {messages.map((message) => (
                <article
                  key={message.id}
                  aria-label={`Mensagem ${message.sequence}`}
                  className={`min-w-0 rounded-xl border border-border p-4 ${message.role === "user" ? "bg-secondary/40" : "bg-card"}`}
                >
                  <p className="mb-2 text-xs font-semibold text-muted-foreground">
                    {message.role === "user" ? "Você" : "Assistente"}
                    {message.replyToMessageId && " · resposta vinculada"}
                  </p>
                  <SupportMessageView message={message} />
                </article>
              ))}
            </div>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void send();
              }}
              className="mt-5 space-y-3"
            >
              <label className="block text-sm font-medium">
                Sua mensagem
                <textarea
                  className="support-input mt-2 min-h-28"
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                  maxLength={4000}
                  required
                />
              </label>
              <Button type="submit" disabled={busy || !text.trim()}>
                {busy ? "Enviando…" : "Enviar mensagem"}
              </Button>
            </form>
          </Panel>
          {jobs.map((jobId) => (
            <AiJobStatus key={jobId} jobId={jobId} onFinished={refresh} />
          ))}
          <Panel title="Atendimento humano">
            <p className="text-sm text-muted-foreground">
              Compartilhe somente as mensagens que deseja enviar à equipe. A abertura é confirmada
              após a gravação.
            </p>
            {!handoff && (
              <Button
                className="mt-3"
                variant="outline"
                onClick={() => {
                  setHandoff(true);
                  setSelected([]);
                  setTicket(null);
                }}
              >
                Solicitar atendimento humano
              </Button>
            )}
            {handoff && (
              <form
                className="mt-4 space-y-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  void confirmTicket();
                }}
              >
                <label className="block text-sm">
                  Assunto do atendimento
                  <input
                    className="support-input mt-2"
                    minLength={3}
                    maxLength={200}
                    required
                    value={subject}
                    onChange={(event) => {
                      setSubject(event.target.value);
                      ticketKey.current = null;
                    }}
                  />
                </label>
                <fieldset className="space-y-3">
                  <legend className="mb-2 text-sm">
                    Mensagens para compartilhar (opcional, até 20)
                  </legend>
                  {messages.map((message) => (
                    <label
                      key={message.id}
                      className="flex items-start gap-2 rounded-lg border border-border p-3 text-sm"
                    >
                      <input
                        type="checkbox"
                        aria-label={`Compartilhar mensagem ${message.sequence}`}
                        checked={selected.includes(message.id)}
                        disabled={!selected.includes(message.id) && selected.length >= 20}
                        onChange={(event) => {
                          setSelected((old) =>
                            event.target.checked
                              ? [...old, message.id]
                              : old.filter((item) => item !== message.id),
                          );
                          ticketKey.current = null;
                        }}
                      />
                      <span className="min-w-0 break-words">
                        {message.role === "user" ? "Você" : "Assistente"}:{" "}
                        {message.text.slice(0, 200)}
                        {message.sources.length || message.facts.length
                          ? " (inclui as fontes e os dados exibidos nesta mensagem)"
                          : ""}
                      </span>
                    </label>
                  ))}
                </fieldset>
                <div className="flex flex-wrap gap-2">
                  <Button type="submit" disabled={confirming || subject.trim().length < 3}>
                    {confirming ? "Confirmando…" : "Confirmar abertura do chamado"}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={confirming}
                    onClick={() => setHandoff(false)}
                  >
                    Cancelar
                  </Button>
                </div>
              </form>
            )}
            {ticket && (
              <p role="status" className="mt-4 font-medium">
                Chamado confirmado: {ticket.protocol}. Acompanhe em Meus atendimentos.
              </p>
            )}
            <p className="mt-3 text-sm">
              <a className="text-primary underline" href="/atendimentos">
                Meus atendimentos
              </a>
            </p>
          </Panel>
        </div>
        <aside className="min-w-0 space-y-4">
          <Panel title="Suas conversas">
            <Button variant="outline" onClick={() => void list()}>
              Atualizar histórico
            </Button>
            <ul className="mt-3 space-y-2">
              {conversations.map((item) => (
                <li key={item.id}>
                  <a
                    className="text-sm text-primary underline"
                    href={`/assistente?conversationId=${item.id}`}
                  >
                    Conversa de {new Date(item.createdAt).toLocaleString("pt-BR")}
                  </a>
                </li>
              ))}
            </ul>
            {nextCursor && (
              <Button variant="outline" onClick={() => void list(nextCursor)}>
                Mais conversas
              </Button>
            )}
          </Panel>
          <Panel title="Dados da minha conta">
            <Button variant="outline" onClick={() => void ownContext()}>
              Consultar meus dados
            </Button>
            <div className="mt-3">
              <SupportFacts facts={facts} />
            </div>
          </Panel>
          <Panel title="Ajuda oficial">
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void officialHelp();
              }}
            >
              <label className="block text-sm">
                Buscar ajuda
                <input
                  className="support-input my-2"
                  value={helpQuery}
                  onChange={(event) => setHelpQuery(event.target.value)}
                  maxLength={500}
                />
              </label>
              <Button variant="outline" type="submit">
                Consultar artigos
              </Button>
            </form>
            {articles.map((article) => (
              <article className="mt-4 space-y-2" key={article.id}>
                <h3 className="font-semibold">{article.title}</h3>
                <p className="whitespace-pre-wrap break-words text-sm leading-6">{article.body}</p>
              </article>
            ))}
          </Panel>
        </aside>
      </div>
    </div>
  );
}
