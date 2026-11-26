import type { ReleasedResult } from "@/lib/assessments/contracts";
import { Bar, Panel, Stat } from "../ui";
import { ContentRecommendations } from "./ContentRecommendations";
const number = (value: number) =>
  value.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 2 });
export function AssessmentResult({ result }: { result: ReleasedResult | null }) {
  if (!result)
    return (
      <Panel>
        <h2 className="font-semibold">Aguardando correção do professor</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          A entrega está registrada. O resultado aparecerá após a liberação do professor.
        </p>
      </Panel>
    );
  const topics = new Map<string, { earned: number; total: number }>();
  for (const item of result.items) {
    const name = item.topic || "Assunto não informado",
      old = topics.get(name) ?? { earned: 0, total: 0 };
    topics.set(name, {
      earned: old.earned + item.awardedPoints,
      total: old.total + item.maxPoints,
    });
  }
  return (
    <section className="space-y-4" aria-label="Resultado liberado">
      <h2 className="text-lg font-semibold">Resultado liberado pelo professor</h2>
      <div className="grid gap-3 sm:grid-cols-5">
        <Stat label="Nota" value={`${number(result.score)} / ${result.maxScore}`} />
        <Stat label="Acertos" value={String(result.correct)} />
        <Stat label="Erros" value={String(result.incorrect)} />
        <Stat label="Em branco" value={String(result.unanswered)} />
        <Stat label="Percentual" value={`${Math.round(result.normalizedScore * 10)}%`} />
      </div>
      <Panel title="Comentário do professor">
        <p className="whitespace-pre-wrap text-sm">
          {result.feedback || "Nenhum comentário adicional."}
        </p>
        <p className="mt-3 text-xs text-muted-foreground">
          Liberado em {new Date(result.releasedAt).toLocaleString("pt-BR")} · revisão{" "}
          {result.revision}
        </p>
      </Panel>
      {result.items.length ? (
        <>
          <Panel title="Desempenho por assunto">
            <ul className="space-y-4">
              {[...topics].map(([topic, points]) => (
                <li key={topic}>
                  <p className="mb-2 flex justify-between gap-3 text-sm">
                    <span>{topic}</span>
                    <span>
                      {number(points.earned)} / {number(points.total)} pontos
                    </span>
                  </p>
                  <Bar v={(points.earned * 100) / points.total} />
                </li>
              ))}
            </ul>
          </Panel>
          <Panel title="Revisão das questões">
            <ol className="space-y-4">
              {result.items.map((item, index) => (
                <li key={item.questionId} className="rounded-lg border border-border p-3">
                  <p className="font-semibold">
                    Questão {index + 1} · {number(item.awardedPoints)} / {number(item.maxPoints)}{" "}
                    pontos
                  </p>
                  {item.correctAnswer && (
                    <p className="mt-2 whitespace-pre-wrap text-sm">
                      Resposta correta: {item.correctAnswer}
                    </p>
                  )}
                  {item.feedback && (
                    <p className="mt-2 whitespace-pre-wrap text-sm">{item.feedback}</p>
                  )}
                  {item.explanation && (
                    <p className="mt-2 whitespace-pre-wrap text-sm">{item.explanation}</p>
                  )}
                </li>
              ))}
            </ol>
          </Panel>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">
          A revisão detalhada segue as regras de acesso e as tentativas restantes desta atividade.
        </p>
      )}
      <ContentRecommendations attemptId={result.attemptId} />
    </section>
  );
}
