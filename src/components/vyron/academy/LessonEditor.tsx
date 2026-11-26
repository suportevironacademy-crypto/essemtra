import { useState } from "react";
import { z } from "zod";
import { useAccount } from "../AuthProvider";
import { Panel } from "../ui";
import { Button } from "@/components/ui/button";
import { lessonSchema } from "@/lib/academy/contracts";
import type { CourseModule, LessonDetails, classSchema } from "@/lib/academy/contracts";
import { dateInput, fieldClass, Field, FormError, optionalDate, useCatalogSave } from "./forms";
import { Link } from "@tanstack/react-router";
import { endLiveLessonFn, publishLessonFn } from "@/lib/academy/catalog.functions";

export function LessonEditor({
  lesson,
  courseId,
  modules,
  classes,
  onSaved,
  allowedCommon = true,
}: {
  lesson?: LessonDetails;
  courseId: string;
  modules: CourseModule[];
  classes: z.infer<typeof classSchema>[];
  onSaved: () => void;
  allowedCommon?: boolean;
}) {
  const { account } = useAccount();
  const [draft, setDraft] = useState<LessonDetails>(
    () =>
      lesson ?? {
        id: crypto.randomUUID(),
        courseId,
        moduleId: modules[0]?.id ?? "",
        classId: allowedCommon ? null : (classes[0]?.id ?? null),
        teacherUserId: account?.roles.includes("admin") ? null : (account?.id ?? null),
        kind: "recorded",
        title: "",
        body: "",
        transcript: "",
        videoUrl: null,
        version: 1,
        status: "draft",
        startsAt: null,
        endedAt: null,
        roomId: null,
        position: 0,
      },
  );
  const { save, busy, error, setError } = useCatalogSave();
  const [transitioning, setTransitioning] = useState(false),
    [confirmEnd, setConfirmEnd] = useState(false);
  const clean = !!lesson && JSON.stringify(draft) === JSON.stringify(lesson);
  const transition = async (end = false) => {
    if (!lesson || !clean) return;
    setTransitioning(true);
    setError(null);
    try {
      const result = await (end ? endLiveLessonFn : publishLessonFn)({
        data: { lessonId: lesson.id, expectedVersion: lesson.version },
      });
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setDraft(result.data);
      setConfirmEnd(false);
      onSaved();
    } catch {
      setError(
        "Não foi possível confirmar a alteração. Atualize a aula para consultar a versão salva.",
      );
    } finally {
      setTransitioning(false);
    }
  };
  const update = (patch: Partial<LessonDetails>) => setDraft((old) => ({ ...old, ...patch }));
  const submit = async () => {
    if (!lessonSchema.safeParse(draft).success) {
      setError("Preencha o título, selecione o módulo e confira os campos da aula.");
      return;
    }
    if (
      draft.status === "published" &&
      !draft.body.trim() &&
      !draft.transcript.trim() &&
      !draft.videoUrl
    ) {
      setError("Cadastre o texto oficial, a transcrição ou o vídeo antes de publicar a aula.");
      return;
    }
    const record =
      !lesson && account?.roles.includes("admin") ? { ...draft, teacherUserId: null } : draft;
    const result = await save(
      { entity: "lesson", record, expectedRevision: lesson?.version ?? 0 },
      "Aula salva.",
    );
    if (result) {
      setDraft(lessonSchema.parse(result));
      onSaved();
    }
  };
  return (
    <Panel title={lesson ? `Editar aula · versão ${lesson.version}` : "Nova aula"}>
      <form
        noValidate
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <FormError error={error} />
        <Field label="Título da aula">
          <input
            className={fieldClass}
            value={draft.title}
            maxLength={300}
            onChange={(event) => update({ title: event.target.value })}
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Módulo da aula">
            <select
              className={fieldClass}
              value={draft.moduleId}
              onChange={(event) => update({ moduleId: event.target.value })}
            >
              <option value="">Selecione um módulo</option>
              {modules
                .filter((module) => module.courseId === courseId)
                .map((module) => (
                  <option key={module.id} value={module.id}>
                    {module.title}
                  </option>
                ))}
            </select>
          </Field>
          <Field label="Turma da aula">
            <select
              className={fieldClass}
              value={draft.classId ?? ""}
              onChange={(event) => update({ classId: event.target.value || null })}
            >
              <option value="" disabled={!allowedCommon}>
                Conteúdo comum do curso
              </option>
              {classes
                .filter((group) => group.courseId === courseId)
                .map((group) => (
                  <option key={group.id} value={group.id}>
                    {group.title}
                  </option>
                ))}
            </select>
          </Field>
        </div>
        <Field label="Texto oficial da aula">
          <textarea
            className={fieldClass}
            rows={9}
            maxLength={300000}
            value={draft.body}
            onChange={(event) => update({ body: event.target.value })}
          />
        </Field>
        <Field label="Transcrição oficial">
          <textarea
            className={fieldClass}
            rows={5}
            maxLength={300000}
            value={draft.transcript}
            onChange={(event) => update({ transcript: event.target.value })}
          />
        </Field>
        <Field label="Endereço HTTPS do vídeo (opcional)">
          <input
            className={fieldClass}
            type="url"
            value={draft.videoUrl ?? ""}
            onChange={(event) => update({ videoUrl: event.target.value || null })}
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Tipo de aula">
            <select
              className={fieldClass}
              value={draft.kind}
              onChange={(event) => update({ kind: event.target.value as LessonDetails["kind"] })}
            >
              <option value="recorded">Conteúdo gravado ou em texto</option>
              <option value="live">Aula ao vivo</option>
            </select>
          </Field>
          <Field label="Estado da aula">
            <select
              className={fieldClass}
              value={draft.status}
              onChange={(event) =>
                update({ status: event.target.value as LessonDetails["status"] })
              }
            >
              <option value="draft">Rascunho</option>
              <option value="published">Publicada</option>
              <option value="archived">Arquivada</option>
            </select>
          </Field>
          <Field label="Ordem da aula">
            <input
              className={fieldClass}
              type="number"
              min={0}
              value={draft.position}
              onChange={(event) => update({ position: Number(event.target.value) })}
            />
          </Field>
        </div>
        {draft.kind === "live" && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Início da aula ao vivo">
              <input
                className={fieldClass}
                type="datetime-local"
                value={dateInput(draft.startsAt)}
                onChange={(event) => update({ startsAt: optionalDate(event.target.value) })}
              />
            </Field>
            <p className="self-center text-sm">
              {draft.endedAt
                ? `Encerrada em ${new Date(draft.endedAt).toLocaleString("pt-BR")}`
                : "O encerramento será registrado ao confirmar o fim da aula."}
            </p>
          </div>
        )}
        <p className="text-xs text-muted-foreground">
          Salvar uma alteração cria uma nova versão e preserva o conteúdo das versões anteriores.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={busy || transitioning}>
            {busy ? "Salvando…" : "Salvar aula"}
          </Button>
          {lesson?.status === "draft" && (
            <Button
              type="button"
              variant="outline"
              disabled={!clean || busy || transitioning}
              onClick={() => void transition()}
            >
              Publicar versão salva
            </Button>
          )}
          {lesson?.kind === "live" && lesson.status === "published" && !lesson.endedAt && (
            <Button
              type="button"
              variant="outline"
              disabled={!clean || busy || transitioning}
              onClick={() => setConfirmEnd(true)}
            >
              Encerrar aula ao vivo
            </Button>
          )}
          <Button asChild type="button" variant="outline">
            <Link to="/atividade">Acompanhar automações</Link>
          </Button>
        </div>
        {confirmEnd && (
          <div
            role="group"
            aria-label="Confirmação do encerramento"
            className="space-y-3 rounded-lg border p-3"
          >
            <p className="text-sm">
              Confirmar o fim desta aula? O horário será registrado pelo servidor. Se autorizada, a
              automação criará um rascunho para revisão.
            </p>
            <Button type="button" disabled={transitioning} onClick={() => void transition(true)}>
              Confirmar encerramento
            </Button>
            <Button type="button" variant="outline" onClick={() => setConfirmEnd(false)}>
              Voltar
            </Button>
          </div>
        )}
        {lesson && (
          <div className="space-y-3 border-t border-border pt-4">
            <p className="text-sm font-semibold">Avaliações desta aula</p>
            <div className="flex flex-wrap gap-2">
              <Button asChild type="button" variant="outline">
                <Link
                  to="/professor/avaliacoes"
                  search={{
                    courseId: lesson.courseId,
                    lessonId: lesson.id,
                    ...(lesson.classId ? { classId: lesson.classId } : {}),
                    kind: "exercise",
                  }}
                >
                  Gerar exercício
                </Link>
              </Button>
              <Button asChild type="button" variant="outline">
                <Link
                  to="/professor/avaliacoes"
                  search={{
                    courseId: lesson.courseId,
                    lessonId: lesson.id,
                    ...(lesson.classId ? { classId: lesson.classId } : {}),
                    kind: "exam",
                  }}
                >
                  Gerar prova
                </Link>
              </Button>
              <Button asChild type="button" variant="outline">
                <Link
                  to="/professor/avaliacoes"
                  search={{ courseId: lesson.courseId, lessonId: lesson.id, tab: "corrections" }}
                >
                  Analisar resultados
                </Link>
              </Button>
              <Button asChild type="button" variant="outline">
                <Link
                  to="/professor/avaliacoes"
                  search={{ courseId: lesson.courseId, lessonId: lesson.id, kind: "exercise" }}
                >
                  Criar revisão da aula
                </Link>
              </Button>
              <Button type="button" variant="outline" disabled>
                Buscar conteúdo com IA · em preparação
              </Button>
            </div>
          </div>
        )}
      </form>
    </Panel>
  );
}
