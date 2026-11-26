import { useState } from "react";
import { toast } from "sonner";
import type { ReactNode } from "react";
import { saveCatalogEntityFn } from "@/lib/academy/catalog.functions";
import { catalogCommandSchema } from "@/lib/academy/contracts";
import type { CatalogCommand, CatalogRecord } from "@/lib/academy/contracts";

export const fieldClass =
  "mt-1 w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2 text-sm";
export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block min-w-0 text-sm">
      {label}
      {children}
    </label>
  );
}
export function FormError({ error }: { error: string | null }) {
  return error ? (
    <p
      role="alert"
      className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm"
    >
      {error}
    </p>
  ) : null;
}
export function useCatalogSave() {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null);
  const save = async (command: CatalogCommand, message: string): Promise<CatalogRecord | null> => {
    setError(null);
    const input = catalogCommandSchema.safeParse(command);
    if (!input.success) {
      setError("Confira os campos e selecione as referências do cadastro.");
      return null;
    }
    setBusy(true);
    try {
      const result = await saveCatalogEntityFn({ data: input.data });
      if (!result.ok) {
        setError(result.message);
        return null;
      }
      toast.success(message);
      return result.data;
    } catch {
      setError("Não foi possível salvar. Verifique a conexão e tente novamente.");
      return null;
    } finally {
      setBusy(false);
    }
  };
  return { save, busy, error, setError };
}
export function optionalDate(value: string): string | null {
  return value ? new Date(value).toISOString() : null;
}
export function dateInput(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
