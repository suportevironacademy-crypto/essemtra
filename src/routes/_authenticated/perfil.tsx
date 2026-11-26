import { createFileRoute } from "@tanstack/react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { AppShell, Page } from "@/components/vyron/AppShell";
import { Avatar, Field, Panel, PageHead, Stat, btnPrimary } from "@/components/vyron/ui";
import { meta } from "@/components/vyron/meta";
import { useEffect, useState } from "react";
import { useAccount } from "@/components/vyron/AuthProvider";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/_authenticated/perfil")({
  head: () => meta("Perfil", "Seus dados pessoais e plano na VYRON ACADEMY."),
  component: Perfil,
});

function Perfil() {
  const { account } = useAccount();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  useEffect(() => {
    setName(account?.profile.display_name ?? "");
    void supabase.auth.getUser().then(({ data }) => setEmail(data.user?.email ?? ""));
  }, [account]);
  async function save() {
    if (!account || !name.trim()) return;
    const { error } = await supabase
      .from("profiles")
      .update({ display_name: name.trim() })
      .eq("id", account.id);
    if (error) toast.error("Não foi possível salvar seu perfil.");
    else {
      await supabase.auth.updateUser({ data: { display_name: name.trim() } });
      toast.success("Perfil atualizado.");
    }
  }
  return (
    <AppShell role="aluno">
      <Page>
        <PageHead title="Perfil" />
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_26%]">
          <Panel title="Dados pessoais">
            <div className="mb-4 flex items-center gap-4">
              <Avatar name={name || "Aluno"} className="h-16 w-16 text-lg" />
              <div>
                <p className="font-display text-lg font-bold">{name || "Meu perfil"}</p>
                <p className="text-sm text-muted-foreground">Conta VYRON Academy</p>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-2 text-sm">
                Nome completo
                <input
                  maxLength={100}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="rounded-lg border border-input bg-background px-3 py-2"
                />
              </label>
              <label className="grid gap-2 text-sm">
                E-mail
                <input
                  type="email"
                  readOnly
                  value={email}
                  className="rounded-lg border border-input bg-background px-3 py-2 text-muted-foreground"
                />
              </label>
            </div>
            <Button variant="ghost" onClick={() => void save()} className={`mt-4 ${btnPrimary}`}>
              Salvar alterações
            </Button>
          </Panel>
          <aside className="space-y-3">
            <Stat label="Plano" value="Evolução" hint="Renova em 10/11/2026" />
            <Stat label="Média geral" value="87%" />
            <Stat label="Frequência" value="92%" />
          </aside>
        </div>
      </Page>
    </AppShell>
  );
}
