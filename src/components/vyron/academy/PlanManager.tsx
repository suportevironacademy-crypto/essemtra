import { useState } from "react";
import { z } from "zod";
import { AppShell, Page } from "../AppShell";
import { Panel, PageHead, Table } from "../ui";
import { Button } from "@/components/ui/button";
import { useAcademyCatalog } from "@/hooks/useAcademyCatalog";
import { planSchema } from "@/lib/academy/contracts";
import { Field, fieldClass, FormError, useCatalogSave } from "./forms";

type Plan = z.infer<typeof planSchema>;
export function PlanManager() {
  const { data, loading, error: loadError, refresh } = useAcademyCatalog();
  const [draft, setDraft] = useState<Plan | null>(null),
    [isNew, setNew] = useState(false),
    [price, setPrice] = useState("");
  const { save, busy, error, setError } = useCatalogSave();
  const edit = (plan: Plan, fresh: boolean) => {
    setDraft(plan);
    setNew(fresh);
    setPrice(plan.priceCents === null ? "" : (plan.priceCents / 100).toFixed(2));
    setError(null);
  };
  const submit = async () => {
    if (!draft) return;
    let cents: number | null = null;
    if (price.trim()) {
      if (!/^\d{1,12}(?:[.,]\d{1,2})?$/.test(price.trim())) {
        setError("Informe um preço válido com até duas casas decimais.");
        return;
      }
      const [whole, fraction = ""] = price.trim().replace(",", ".").split(".");
      cents = Number(BigInt(whole!) * 100n + BigInt(fraction.padEnd(2, "0")));
    }
    const result = await save(
      {
        entity: "plan",
        expectedRevision: isNew ? 0 : draft.revision,
        record: { ...draft, priceCents: cents },
      },
      "Plano salvo.",
    );
    if (result) {
      setDraft(null);
      refresh();
    }
  };
  return (
    <AppShell role="admin">
      <Page>
        <div className="space-y-4">
          <PageHead title="Planos" sub="Cadastre os planos vinculados às matrículas.">
            <Button
              onClick={() =>
                edit(
                  {
                    id: crypto.randomUUID(),
                    title: "",
                    description: "",
                    priceCents: null,
                    currency: "BRL",
                    active: true,
                    revision: 1,
                  },
                  true,
                )
              }
            >
              Novo plano
            </Button>
          </PageHead>
          <FormError error={loadError ?? error} />
          {loading && <p role="status">Carregando planos…</p>}
          {draft && (
            <Panel title={isNew ? "Novo plano" : "Editar plano"}>
              <form
                noValidate
                className="space-y-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  void submit();
                }}
              >
                <Field label="Título do plano">
                  <input
                    className={fieldClass}
                    value={draft.title}
                    onChange={(event) => setDraft({ ...draft, title: event.target.value })}
                  />
                </Field>
                <Field label="Descrição do plano">
                  <textarea
                    className={fieldClass}
                    rows={3}
                    value={draft.description}
                    onChange={(event) => setDraft({ ...draft, description: event.target.value })}
                  />
                </Field>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Preço do plano (vazio = não informado)">
                    <input
                      className={fieldClass}
                      inputMode="decimal"
                      value={price}
                      onChange={(event) => setPrice(event.target.value)}
                    />
                  </Field>
                  <Field label="Moeda do plano">
                    <input
                      className={fieldClass}
                      maxLength={3}
                      value={draft.currency}
                      onChange={(event) =>
                        setDraft({ ...draft, currency: event.target.value.toUpperCase() })
                      }
                    />
                  </Field>
                </div>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={draft.active}
                    onChange={(event) => setDraft({ ...draft, active: event.target.checked })}
                  />
                  Plano ativo
                </label>
                <div className="flex gap-2">
                  <Button type="submit" disabled={busy}>
                    Salvar plano
                  </Button>
                  <Button type="button" variant="outline" onClick={() => setDraft(null)}>
                    Fechar edição
                  </Button>
                </div>
              </form>
            </Panel>
          )}
          {data?.plans.length ? (
            <Table
              head={["Plano", "Preço", "Estado", "Ação"]}
              rows={data.plans.map((plan) => [
                plan.title,
                plan.priceCents === null
                  ? "Preço não informado"
                  : new Intl.NumberFormat("pt-BR", {
                      style: "currency",
                      currency: plan.currency,
                    }).format(plan.priceCents / 100),
                plan.active ? "Ativo" : "Inativo",
                <Button key="edit" variant="outline" onClick={() => edit(plan, false)}>
                  Editar plano
                </Button>,
              ])}
            />
          ) : (
            !loading && <Panel>Nenhum plano cadastrado.</Panel>
          )}
        </div>
      </Page>
    </AppShell>
  );
}
