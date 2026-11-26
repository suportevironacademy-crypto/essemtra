import type { SupportMessage } from "@/lib/support/contracts";
export function SupportFacts({ facts }: { facts: SupportMessage["facts"] }) {
  return (
    <div className="space-y-3">
      {facts.map((fact) => (
        <section
          key={fact.section}
          className="rounded-lg border border-border bg-background/50 p-3 text-sm"
        >
          {fact.value.state === "not_permitted" ? (
            <p>Consulta não permitida para este dado.</p>
          ) : fact.value.state === "not_recorded" ? (
            <p>
              {fact.section === "plans"
                ? "Nenhum plano cadastrado para esta conta."
                : "Nenhuma informação registrada nesta consulta."}
            </p>
          ) : (
            <>
              {fact.section === "plans" && (
                <>
                  <h3 className="font-semibold">Planos registrados</h3>
                  {fact.value.data.map((plan) => (
                    <p key={plan.id}>
                      {plan.title} ·{" "}
                      {plan.priceCents === null
                        ? "Preço não cadastrado"
                        : new Intl.NumberFormat("pt-BR", {
                            style: "currency",
                            currency: plan.currency,
                          }).format(plan.priceCents / 100)}{" "}
                      · {plan.active ? "Ativo" : "Inativo"}
                    </p>
                  ))}
                </>
              )}
              {fact.section === "enrollments" && (
                <>
                  <h3 className="font-semibold">Matrículas</h3>
                  {fact.value.data.map((item) => (
                    <p key={item.id}>
                      {item.courseTitle} ·{" "}
                      {item.status === "active"
                        ? "Ativa"
                        : item.status === "suspended"
                          ? "Suspensa"
                          : "Encerrada"}
                    </p>
                  ))}
                </>
              )}
              {fact.section === "progress" && (
                <>
                  <h3 className="font-semibold">Progresso confirmado</h3>
                  <p>
                    {fact.value.data.filter((item) => item.completedAt).length} conclusões
                    registradas nas versões consultadas.
                  </p>
                  {fact.value.data.map((item) => (
                    <p key={item.lessonId}>
                      Aula{" "}
                      <a className="text-primary underline" href={`/aula/${item.lessonId}`}>
                        abrir conteúdo
                      </a>{" "}
                      ·{" "}
                      {item.completedAt
                        ? new Date(item.completedAt).toLocaleString("pt-BR")
                        : "Ainda sem conclusão"}
                    </p>
                  ))}
                </>
              )}
              {fact.section === "grades" && (
                <>
                  <h3 className="font-semibold">Resultados</h3>
                  <p>{fact.value.data.pendingCount} entrega(s) aguardando correção do professor.</p>
                  {fact.value.data.released.map((item) => (
                    <div key={item.attemptId} className="mt-2">
                      <p>
                        {item.title} · nota liberada {item.score} / {item.maxScore}
                      </p>
                      <p className="whitespace-pre-wrap">{item.feedback}</p>
                    </div>
                  ))}
                </>
              )}
              {fact.section === "nextLessons" && (
                <>
                  <h3 className="font-semibold">Próximas aulas</h3>
                  {fact.value.data.map((item) => (
                    <p key={item.lessonId}>
                      <a className="text-primary underline" href={`/aula/${item.lessonId}`}>
                        {item.title}
                      </a>{" "}
                      · {new Date(item.startsAt).toLocaleString("pt-BR")}
                    </p>
                  ))}
                </>
              )}
            </>
          )}
        </section>
      ))}
    </div>
  );
}
export function SupportMessageView({ message }: { message: SupportMessage }) {
  return (
    <div className="min-w-0 space-y-3 break-words">
      <p className="whitespace-pre-wrap text-sm leading-6">{message.text}</p>
      <SupportFacts facts={message.facts} />
      {message.sources.map((source) => (
        <blockquote
          key={source.referenceId}
          className="rounded-lg border-l-2 border-primary bg-secondary/40 p-3 text-sm"
        >
          <a className="font-medium text-primary underline" href={source.url}>
            {source.title}
          </a>
          <p className="mt-2 whitespace-pre-wrap">{source.excerpt}</p>
        </blockquote>
      ))}
      {message.actions.map((action) => (
        <p key={action.jobId} className="text-sm">
          <a className="text-primary underline" href={action.url}>
            Acompanhar rascunho ou análise
          </a>{" "}
          · {action.status}. Revisão do professor obrigatória.
        </p>
      ))}
    </div>
  );
}
