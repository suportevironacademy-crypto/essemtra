import { useCallback, useEffect, useRef, useState } from "react";
import { AppShell } from "../AppShell";
import type { Role } from "../AppShell";
import { useAccount } from "../AuthProvider";
import { Button } from "@/components/ui/button";
import { PageHead, Panel } from "../ui";
import {
  listSupportTicketsFn,
  getSupportTicketFn,
  replySupportTicketFn,
  updateSupportTicketFn,
} from "@/lib/support.functions";
import type { SupportTicket } from "@/lib/support/contracts";
import { SupportMessageView } from "./SupportFacts";
const labels = { open: "Aberto", in_progress: "Em atendimento", resolved: "Resolvido" };
export function SupportTickets({ role }: { role: Role }) {
  const { account, loading } = useAccount();
  if (loading) return <p role="status">Carregando conta…</p>;
  if (!account || (role === "admin" && !account.roles.includes("admin")))
    return <p role="alert">Acesso restrito.</p>;
  return (
    <AppShell role={role}>
      <TicketBody key={account.id} admin={role === "admin"} />
    </AppShell>
  );
}
function TicketBody({ admin }: { admin: boolean }) {
  const [tickets, setTickets] = useState<SupportTicket[]>([]),
    [selected, setSelected] = useState<SupportTicket | null>(null),
    [cursor, setCursor] = useState<string | null>(null),
    [filter, setFilter] = useState(""),
    [text, setText] = useState(""),
    [status, setStatus] = useState<SupportTicket["status"]>("open"),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const alive = useRef(true),
    readVersion = useRef(0);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      readVersion.current++;
    };
  }, []);
  const load = useCallback(
    async (next?: string) => {
      const version = ++readVersion.current;
      setError("");
      setBusy(true);
      try {
        const result = await listSupportTicketsFn({
          data: {
            limit: 20,
            ...(filter ? { status: filter as SupportTicket["status"] } : {}),
            ...(next ? { cursor: next } : {}),
          },
        });
        if (!alive.current || version !== readVersion.current) return;
        if (!result.ok) throw Error(result.message);
        setTickets((old) => (next ? [...old, ...result.data.tickets] : result.data.tickets));
        setCursor(result.data.nextCursor);
      } catch (cause) {
        if (alive.current && version === readVersion.current)
          setError(
            cause instanceof Error ? cause.message : "Não foi possível carregar os atendimentos.",
          );
      } finally {
        if (alive.current && version === readVersion.current) setBusy(false);
      }
    },
    [filter],
  );
  useEffect(() => {
    void load();
  }, [load]);
  async function open(id: string) {
    setError("");
    setBusy(true);
    try {
      const result = await getSupportTicketFn({ data: { id } });
      if (!alive.current) return;
      if (!result.ok) throw Error(result.message);
      setSelected(result.data);
      setStatus(result.data.status);
    } catch (cause) {
      if (alive.current)
        setError(cause instanceof Error ? cause.message : "Atendimento indisponível.");
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  async function change(reply: boolean) {
    if (!selected) return;
    setError("");
    setBusy(true);
    try {
      const result = reply
        ? await replySupportTicketFn({
            data: { ticketId: selected.id, expectedRevision: selected.revision, text },
          })
        : await updateSupportTicketFn({
            data: { ticketId: selected.id, expectedRevision: selected.revision, status },
          });
      if (!alive.current) return;
      if (!result.ok) throw Error(result.message);
      setSelected(result.data);
      setTickets((old) => old.map((row) => (row.id === result.data.id ? result.data : row)));
      if (reply) setText("");
    } catch (cause) {
      if (alive.current)
        setError(
          cause instanceof Error
            ? cause.message
            : "Alteração não confirmada. Atualize e tente novamente.",
        );
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  return (
    <div className="ai-support-page mx-auto max-w-6xl space-y-5 p-4 sm:p-6">
      <PageHead
        title={admin ? "Atendimentos da plataforma" : "Meus atendimentos"}
        sub="Acompanhe os chamados e as respostas disponíveis na plataforma."
      >
        <Button
          variant="outline"
          disabled={busy}
          onClick={() => {
            void load();
            if (selected) void open(selected.id);
          }}
        >
          Atualizar atendimentos
        </Button>
      </PageHead>
      {error && <p role="alert">{error}</p>}
      {busy && <p role="status">Consultando atendimento…</p>}
      <label className="block max-w-sm text-sm">
        Filtrar por estado
        <select
          className="support-input mt-2"
          value={filter}
          onChange={(event) => {
            setFilter(event.target.value);
            setSelected(null);
          }}
        >
          <option value="">Todos</option>
          {Object.entries(labels).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <div className="grid min-w-0 gap-5 lg:grid-cols-[300px_minmax(0,1fr)]">
        <Panel title="Chamados">
          <ul className="space-y-3">
            {tickets.map((ticket) => (
              <li key={ticket.id} className="rounded-lg border border-border p-3 text-sm">
                <p className="font-medium">{ticket.subject}</p>
                <p>{labels[ticket.status]}</p>
                <button
                  type="button"
                  className="mt-2 text-primary underline"
                  onClick={() => {
                    setText("");
                    void open(ticket.id);
                  }}
                >
                  Abrir {ticket.protocol}
                </button>
              </li>
            ))}
          </ul>
          {!tickets.length && !busy && <p>Nenhum chamado registrado neste filtro.</p>}
          {cursor && (
            <Button variant="outline" disabled={busy} onClick={() => void load(cursor)}>
              Mais atendimentos
            </Button>
          )}
        </Panel>
        {selected ? (
          <div className="min-w-0 space-y-4">
            <Panel title={selected.subject}>
              <p className="break-words text-sm">
                {selected.protocol} · {labels[selected.status]} · revisão {selected.revision}
              </p>
              <p className="mt-2 text-xs text-muted-foreground">
                Aberto em {new Date(selected.createdAt).toLocaleString("pt-BR")}
              </p>
            </Panel>
            <Panel title="Histórico compartilhado">
              {selected.sharedMessages.length ? (
                <div className="space-y-4">
                  {selected.sharedMessages.map((message) => (
                    <article className="rounded-lg border border-border p-3" key={message.id}>
                      <p className="mb-2 text-xs font-semibold">
                        {message.role === "user" ? "Solicitante" : "Assistente"}
                      </p>
                      <SupportMessageView message={message} />
                    </article>
                  ))}
                </div>
              ) : (
                <p className="text-sm">O solicitante compartilhou apenas o assunto.</p>
              )}
            </Panel>
            <Panel title="Respostas da equipe">
              <ul className="space-y-4">
                {selected.replies.map((reply) => (
                  <li className="rounded-lg border border-border p-3" key={reply.id}>
                    <p className="whitespace-pre-wrap break-words text-sm">{reply.text}</p>
                    <p className="mt-2 text-xs text-muted-foreground">
                      {new Date(reply.createdAt).toLocaleString("pt-BR")}
                    </p>
                  </li>
                ))}
              </ul>
              {!selected.replies.length && (
                <p className="text-sm">Aguardando resposta da equipe.</p>
              )}
            </Panel>
            {admin && (
              <Panel title="Responder atendimento">
                <form
                  className="space-y-3"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void change(true);
                  }}
                >
                  <label className="block text-sm">
                    Resposta ao solicitante
                    <textarea
                      className="support-input mt-2 min-h-28"
                      required
                      maxLength={8000}
                      value={text}
                      onChange={(event) => setText(event.target.value)}
                    />
                  </label>
                  <Button disabled={busy || !text.trim()}>Enviar resposta na plataforma</Button>
                </form>
                <div className="mt-5 space-y-3">
                  <label className="block text-sm">
                    Estado do atendimento
                    <select
                      className="support-input mt-2"
                      value={status}
                      onChange={(event) => setStatus(event.target.value as SupportTicket["status"])}
                    >
                      {Object.entries(labels).map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <Button
                    variant="outline"
                    disabled={busy || status === selected.status}
                    onClick={() => void change(false)}
                  >
                    Salvar estado
                  </Button>
                  <p className="text-xs text-muted-foreground">
                    Recarregar o atendimento preserva o texto ainda não enviado.
                  </p>
                  <Button variant="outline" disabled={busy} onClick={() => void open(selected.id)}>
                    Recarregar atendimento
                  </Button>
                </div>
              </Panel>
            )}
          </div>
        ) : (
          <Panel>
            <p className="text-sm text-muted-foreground">
              Selecione um chamado para consultar o histórico compartilhado.
            </p>
          </Panel>
        )}
      </div>
    </div>
  );
}
