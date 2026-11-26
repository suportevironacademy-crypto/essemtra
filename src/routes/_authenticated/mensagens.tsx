import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AppShell, Page } from "@/components/vyron/AppShell";
import { Avatar, PageHead, btnPrimary } from "@/components/vyron/ui";
import { meta } from "@/components/vyron/meta";

export const Route = createFileRoute("/_authenticated/mensagens")({
  head: () => meta("Mensagens", "Converse com seus professores e com a coordenação."),
  component: Mensagens,
});

const threads = [
  {
    n: "Prof. Carlos Mendes",
    last: "Ótimo trabalho na avaliação!",
    msgs: [
      ["Prof. Carlos Mendes", "Olá João, revisei sua prova de gramática."],
      ["Prof. Carlos Mendes", "Ótimo trabalho na avaliação!"],
    ],
  },
  {
    n: "Prof. Ana Costa",
    last: "A aula de sexta foi remarcada.",
    msgs: [["Prof. Ana Costa", "A aula de sexta foi remarcada para 20:00."]],
  },
  {
    n: "Coordenação VYRON",
    last: "Seu certificado está disponível.",
    msgs: [["Coordenação VYRON", "Seu certificado do Nível 1 está disponível."]],
  },
];

function Mensagens() {
  const [sel, setSel] = useState(0);
  const [extra, setExtra] = useState<string[]>([]);
  const [text, setText] = useState("");
  const t = threads[sel] ?? threads[0];
  if (!t) return null;
  return (
    <AppShell role="aluno">
      <Page>
        <PageHead title="Mensagens" />
        <div className="grid min-h-[480px] overflow-hidden rounded-lg border border-border bg-card md:grid-cols-[280px_1fr]">
          <ul className="border-b border-border md:border-b-0 md:border-r">
            {threads.map((th, i) => (
              <li key={th.n}>
                <button
                  onClick={() => {
                    setSel(i);
                    setExtra([]);
                  }}
                  className={`flex w-full items-center gap-3 px-4 py-3 text-left ${i === sel ? "bg-secondary" : "hover:bg-secondary/50"}`}
                >
                  <Avatar name={th.n.replace("Prof. ", "")} />
                  <div className="min-w-0">
                    <p className="text-sm font-semibold">{th.n}</p>
                    <p className="truncate text-xs text-muted-foreground">{th.last}</p>
                  </div>
                </button>
              </li>
            ))}
          </ul>
          <div className="min-w-0 flex flex-col">
            <div className="border-b border-border px-4 py-3 font-semibold">{t.n}</div>
            <div className="flex-1 space-y-2 p-4">
              {t.msgs.map(([, m], i) => (
                <p key={i} className="w-fit max-w-[80%] rounded-lg bg-secondary px-3 py-2 text-sm">
                  {m}
                </p>
              ))}
              {extra.map((m, i) => (
                <p
                  key={i}
                  className="ml-auto w-fit max-w-[80%] rounded-lg bg-primary px-3 py-2 text-sm text-primary-foreground"
                >
                  {m}
                </p>
              ))}
            </div>
            <form
              className="flex gap-2 border-t border-border p-3"
              onSubmit={(e) => {
                e.preventDefault();
                if (text.trim()) {
                  setExtra([...extra, text]);
                  setText("");
                }
              }}
            >
              <input
                aria-label="Sua mensagem"
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Escreva sua mensagem..."
                className="min-w-0 flex-1 rounded-lg border border-input bg-background px-3 py-2 text-sm"
              />
              <Button
                aria-label="Enviar mensagem"
                type="submit"
                variant="ghost"
                className={`shrink-0 ${btnPrimary}`}
              >
                <Send className="h-4 w-4" />
              </Button>
            </form>
          </div>
        </div>
      </Page>
    </AppShell>
  );
}
