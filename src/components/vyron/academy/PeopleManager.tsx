import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { AppShell, Page } from "../AppShell";
import { PageHead, Panel, Table } from "../ui";
import { Button } from "@/components/ui/button";
import { getAcademyPeopleFn, setTeacherRoleFn } from "@/lib/academy/catalog.functions";
import type { AcademyPerson } from "@/lib/academy/contracts";
import { Field, fieldClass, FormError } from "./forms";

export function PeopleManager({ role }: { role: "aluno" | "professor" }) {
  const [people, setPeople] = useState<AcademyPerson[]>([]),
    [students, setStudents] = useState<AcademyPerson[]>([]),
    [selected, setSelected] = useState(""),
    [error, setError] = useState<string | null>(null),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [cycle, setCycle] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    void Promise.allSettled([
      getAcademyPeopleFn({ data: { role } }),
      ...(role === "professor" ? [getAcademyPeopleFn({ data: { role: "aluno" } })] : []),
    ]).then((results) => {
      if (!active) return;
      for (const [index, result] of results.entries()) {
        if (result.status === "rejected" || !result.value.ok) {
          setError("Não foi possível carregar as contas. Tente novamente.");
          continue;
        }
        if (index === 0) setPeople(result.value.data);
        else setStudents(result.value.data);
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [role, cycle]);
  const changeTeacherRole = async (userId: string, enabled: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const result = await setTeacherRoleFn({ data: { userId, enabled } });
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setSelected("");
      setCycle((value) => value + 1);
    } catch {
      setError("Não foi possível alterar a função desta conta.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <AppShell role="admin">
      <Page>
        <div className="space-y-4">
          <PageHead
            title={role === "professor" ? "Professores" : "Alunos"}
            sub="Contas registradas e funções confirmadas na plataforma."
          >
            <Button variant="outline" onClick={() => setCycle((value) => value + 1)}>
              Atualizar contas
            </Button>
            <Button asChild>
              <Link to="/admin/cursos">Gerenciar matrículas e atribuições</Link>
            </Button>
          </PageHead>
          <FormError error={error} />
          {loading && <p role="status">Carregando contas…</p>}
          {role === "professor" && (
            <Panel title="Conceder função de professor">
              <form
                className="flex flex-wrap items-end gap-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (selected) void changeTeacherRole(selected, true);
                }}
              >
                <div className="min-w-0 flex-1">
                  <Field label="Conta cadastrada">
                    <select
                      className={fieldClass}
                      value={selected}
                      onChange={(event) => setSelected(event.target.value)}
                    >
                      <option value="">Selecione uma conta existente</option>
                      {students
                        .filter(
                          (student) => !people.some((person) => person.userId === student.userId),
                        )
                        .map((person) => (
                          <option key={person.userId} value={person.userId}>
                            {person.displayName} · {person.userId}
                          </option>
                        ))}
                    </select>
                  </Field>
                </div>
                <Button type="submit" disabled={busy || !selected}>
                  Conceder função de professor
                </Button>
              </form>
              <p className="mt-3 text-xs text-muted-foreground">
                Depois, atribua o professor aos cursos ou turmas que poderá administrar.
              </p>
            </Panel>
          )}
          {people.length ? (
            <Table
              head={[
                "Nome",
                "Identificação da conta",
                "Funções",
                ...(role === "professor" ? ["Ação"] : []),
              ]}
              rows={people.map((person) => [
                person.displayName || "Nome não informado",
                <span key="id" className="break-all">
                  {person.userId}
                </span>,
                person.roles
                  .map((item) =>
                    item === "aluno"
                      ? "Aluno"
                      : item === "professor"
                        ? "Professor"
                        : "Administrador",
                  )
                  .join(", "),
                ...(role === "professor"
                  ? [
                      <Button
                        key="revoke"
                        variant="outline"
                        disabled={busy}
                        onClick={() => void changeTeacherRole(person.userId, false)}
                      >
                        Remover função de professor
                      </Button>,
                    ]
                  : []),
              ])}
            />
          ) : (
            !loading && <Panel>Nenhuma conta com esta função.</Panel>
          )}
        </div>
      </Page>
    </AppShell>
  );
}
