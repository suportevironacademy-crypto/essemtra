import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { AppShell, Page, type Role } from "@/components/vyron/AppShell";
import { Field, Panel, PageHead, Select, btnPrimary } from "@/components/vyron/ui";
import { supabase } from "@/integrations/supabase/client";

function Toggle({ label, on: init = true }: { label: string; on?: boolean }) {
  const [on, setOn] = useState(init);
  return (
    <Button
      variant="ghost"
      role="switch"
      aria-checked={on}
      onClick={() => setOn(!on)}
      className="grid h-auto w-full grid-cols-[minmax(0,1fr)_auto] gap-4 whitespace-normal px-0 py-3 text-left text-sm"
    >
      <span className="min-w-0">{label}</span>
      <span
        className={`flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors ${on ? "bg-primary" : "bg-muted"}`}
      >
        <span
          className={`h-4 w-4 rounded-full bg-foreground transition-transform ${on ? "translate-x-4" : ""}`}
        />
      </span>
    </Button>
  );
}

export function SettingsPage({ role }: { role: Role }) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [saving, setSaving] = useState(false);
  async function savePassword() {
    if (!currentPassword || newPassword.length < 8) {
      toast.error("Informe a senha atual e uma nova senha com pelo menos 8 caracteres.");
      return;
    }
    setSaving(true);
    const { error } = await supabase.auth.updateUser({
      password: newPassword,
      current_password: currentPassword,
    });
    setSaving(false);
    if (error) toast.error("Não foi possível alterar a senha. Confira a senha atual.");
    else {
      setCurrentPassword("");
      setNewPassword("");
      toast.success("Senha atualizada.");
    }
  }
  return (
    <AppShell role={role}>
      <Page>
        <PageHead title="Configurações" />
        <div className="grid gap-4 lg:grid-cols-2">
          <Panel title="Notificações">
            <div className="divide-y divide-border">
              <Toggle label="Lembretes de aulas ao vivo" />
              <Toggle label="Novas avaliações" />
              <Toggle label="Mensagens" />
              <Toggle label="Resumo semanal por e-mail" on={false} />
            </div>
          </Panel>
          <Panel title="Preferências">
            <div className="space-y-3">
              <Select
                label="Idioma da plataforma"
                options={["Português (Brasil)", "English", "Español"]}
              />
              <Select label="Fuso horário" options={["America/Sao_Paulo (UTC-3)", "UTC"]} />
            </div>
          </Panel>
          <Panel title="Segurança">
            <div className="space-y-3">
              <label className="grid gap-2 text-sm">
                Senha atual
                <input
                  type="password"
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="rounded-lg border border-input bg-background px-3 py-2"
                />
              </label>
              <label className="grid gap-2 text-sm">
                Nova senha
                <input
                  type="password"
                  autoComplete="new-password"
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="rounded-lg border border-input bg-background px-3 py-2"
                />
              </label>
            </div>
            <Button
              variant="ghost"
              disabled={saving}
              onClick={() => void savePassword()}
              className={`mt-4 ${btnPrimary}`}
            >
              {saving ? "Salvando..." : "Salvar senha"}
            </Button>
          </Panel>
        </div>
      </Page>
    </AppShell>
  );
}
