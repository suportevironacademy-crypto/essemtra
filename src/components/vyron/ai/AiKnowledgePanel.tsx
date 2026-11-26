import { useCallback, useEffect, useRef, useState } from "react";
import { AppShell } from "../AppShell";
import { useAccount } from "../AuthProvider";
import { Button } from "@/components/ui/button";
import { PageHead, Panel } from "../ui";
import { useAcademyCatalog } from "@/hooks/useAcademyCatalog";
import { supabase } from "@/integrations/supabase/client";
import {
  createMaterialUploadFn,
  requestMaterialExtractionFn,
  requestContentIndexFn,
  getContentIndexStatusFn,
  removeMaterialFn,
  getMaterialDownloadFn,
} from "@/lib/ai.functions";
import { listHelpArticlesFn, saveHelpArticleFn } from "@/lib/support.functions";
import type { HelpArticle, HelpArticleDraft } from "@/lib/support/contracts";
import { AiJobStatus } from "./AiJobStatus";
const materialLabels = {
  pending: "Extração pendente",
  processing: "Extração em andamento",
  ready: "Texto extraído",
  needs_content: "Complementação de texto necessária",
  failed: "Falha de extração",
};
type IndexStatus = Extract<
  Awaited<ReturnType<typeof getContentIndexStatusFn>>,
  { ok: true }
>["data"];
export function AiKnowledgePanel({
  role,
  embedded = false,
}: {
  role: "admin" | "professor";
  embedded?: boolean;
}) {
  const { account, loading } = useAccount();
  if (loading) return <p role="status">Carregando conta…</p>;
  if (!account || !account.roles.some((item) => item === role || item === "admin"))
    return <p role="alert">Acesso restrito ao responsável pelo conteúdo.</p>;
  const content = <KnowledgeBody key={account.id} role={role} />;
  return embedded ? content : <AppShell role={role}>{content}</AppShell>;
}
function KnowledgeBody({ role }: { role: "admin" | "professor" }) {
  const [courseId, setCourseId] = useState(""),
    [lessonId, setLessonId] = useState(""),
    [courseCursor, setCourseCursor] = useState<string | undefined>(),
    [file, setFile] = useState<File | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [jobs, setJobs] = useState<string[]>([]),
    [index, setIndex] = useState<IndexStatus | null>(null);
  const [articles, setArticles] = useState<HelpArticle[]>([]),
    [articleCursor, setArticleCursor] = useState<string | null>(null),
    [draft, setDraft] = useState<HelpArticleDraft | null>(null);
  const alive = useRef(true),
    scopeVersion = useRef(0),
    fileInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      scopeVersion.current++;
    };
  }, []);
  const courses = useAcademyCatalog({
      limit: 50,
      ...(courseCursor ? { cursor: courseCursor } : {}),
    }),
    catalog = useAcademyCatalog({ courseId, limit: 100, enabled: !!courseId });
  const loadIndex = useCallback(async () => {
    if (!courseId) return;
    const current = scopeVersion.current;
    try {
      const result = await getContentIndexStatusFn({ data: { courseId } });
      if (!alive.current || current !== scopeVersion.current) return;
      if (!result.ok) throw Error(result.message);
      setIndex(result.data);
    } catch (cause) {
      if (alive.current && current === scopeVersion.current)
        setError(cause instanceof Error ? cause.message : "Não foi possível consultar o índice.");
    }
  }, [courseId]);
  useEffect(() => {
    scopeVersion.current++;
    setIndex(null);
    setLessonId("");
    setError("");
    setFile(null);
    setJobs([]);
    if (fileInput.current) fileInput.current.value = "";
    if (courseId) void loadIndex();
  }, [courseId, loadIndex]);
  const refresh = useCallback(() => {
    catalog.refresh();
    void loadIndex();
  }, [catalog.refresh, loadIndex]);
  async function loadArticles(cursor?: string) {
    try {
      const result = await listHelpArticlesFn({
        data: { limit: 20, ...(cursor ? { cursor } : {}) },
      });
      if (!alive.current) return;
      if (!result.ok) throw Error(result.message);
      setArticles((old) => (cursor ? [...old, ...result.data.articles] : result.data.articles));
      setArticleCursor(result.data.nextCursor);
    } catch (cause) {
      if (alive.current)
        setError(cause instanceof Error ? cause.message : "Não foi possível consultar os artigos.");
    }
  }
  useEffect(() => {
    if (role === "admin") void loadArticles();
  }, [role]);
  async function upload() {
    if (!file || !lessonId) return;
    setError("");
    setNotice("");
    if (
      file.size < 1 ||
      file.size > 20 * 1024 * 1024 ||
      !["application/pdf", "text/plain"].includes(file.type)
    ) {
      setError("Envie um PDF ou texto UTF-8 com até 20 MiB e conteúdo não vazio.");
      return;
    }
    const version = scopeVersion.current;
    setBusy(true);
    try {
      const result = await createMaterialUploadFn({
        data: {
          lessonId,
          mimeType: file.type as "application/pdf" | "text/plain",
          sizeBytes: file.size,
        },
      });
      if (!result.ok) throw Error(result.message);
      const uploaded = await supabase.storage
        .from("academy-materials")
        .uploadToSignedUrl(result.data.path, result.data.token, file, { contentType: file.type });
      if (uploaded.error)
        throw Error(
          "O envio privado não foi confirmado. Selecione novamente o arquivo para tentar outro envio.",
        );
      const extracted = await requestMaterialExtractionFn({
        data: { materialId: result.data.material.id },
      });
      if (!extracted.ok) throw Error(extracted.message);
      if (!alive.current || version !== scopeVersion.current) return;
      setJobs((old) => [...new Set([...old, extracted.data.id])]);
      setNotice("Arquivo privado recebido. Acompanhe a extração antes de construir o índice.");
      setFile(null);
      if (fileInput.current) fileInput.current.value = "";
      catalog.refresh();
    } catch (cause) {
      if (alive.current && version === scopeVersion.current) {
        setError(cause instanceof Error ? cause.message : "Não foi possível confirmar o envio.");
        catalog.refresh();
      }
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  async function buildIndex() {
    if (!index || !courseId) return;
    const version = scopeVersion.current;
    setBusy(true);
    setError("");
    try {
      const result = await requestContentIndexFn({
        data: { courseId, embeddingConfigVersion: index.configVersion },
      });
      if (!alive.current || version !== scopeVersion.current) return;
      if (!result.ok) throw Error(result.message);
      setJobs((old) => [...new Set([...old, result.data.id])]);
    } catch (cause) {
      if (alive.current && version === scopeVersion.current)
        setError(cause instanceof Error ? cause.message : "Não foi possível iniciar a indexação.");
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  async function materialAction(materialId: string, remove: boolean) {
    setBusy(true);
    setError("");
    try {
      if (remove) {
        const result = await removeMaterialFn({ data: { materialId } });
        if (!result.ok) throw Error(result.message);
        catalog.refresh();
      } else {
        const result = await getMaterialDownloadFn({ data: { materialId } });
        if (!result.ok) throw Error(result.message);
        window.open(result.data.url, "_blank", "noopener,noreferrer");
      }
    } catch (cause) {
      if (alive.current)
        setError(cause instanceof Error ? cause.message : "Material indisponível.");
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  async function extract(materialId: string) {
    setBusy(true);
    setError("");
    try {
      const result = await requestMaterialExtractionFn({ data: { materialId } });
      if (!alive.current) return;
      if (!result.ok) throw Error(result.message);
      setJobs((old) => [...new Set([...old, result.data.id])]);
      catalog.refresh();
    } catch (cause) {
      if (alive.current)
        setError(cause instanceof Error ? cause.message : "Extração não confirmada.");
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  async function saveArticle() {
    if (!draft) return;
    setBusy(true);
    setError("");
    try {
      const result = await saveHelpArticleFn({ data: draft });
      if (!alive.current) return;
      if (!result.ok) throw Error(result.message);
      setDraft(result.data);
      setNotice("Artigo salvo.");
      await loadArticles();
    } catch (cause) {
      if (alive.current)
        setError(cause instanceof Error ? cause.message : "Não foi possível salvar o artigo.");
    } finally {
      if (alive.current) setBusy(false);
    }
  }
  return (
    <div className="ai-support-page mx-auto max-w-6xl space-y-5 p-4 sm:p-6">
      <PageHead
        title="Conhecimento oficial"
        sub="Materiais privados, texto verificado, índice do curso e ajuda publicada."
      />
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {(courses.error || catalog.error) && <p role="alert">{courses.error || catalog.error}</p>}
      <Panel title="Curso e materiais">
        <label className="block text-sm">
          Curso do conhecimento
          <select
            className="support-input mt-2"
            value={courseId}
            onChange={(event) => setCourseId(event.target.value)}
            disabled={busy}
          >
            <option value="">Selecione um curso</option>
            {courses.data?.courses.map((course) => (
              <option key={course.id} value={course.id}>
                {course.title}
              </option>
            ))}
          </select>
        </label>
        {courses.data?.nextCursor && (
          <Button
            className="mt-2"
            variant="outline"
            onClick={() => setCourseCursor(courses.data!.nextCursor!)}
          >
            Próximos cursos
          </Button>
        )}
        {courseId && (
          <div className="mt-4 space-y-4">
            <label className="block text-sm">
              Aula do material
              <select
                className="support-input mt-2"
                value={lessonId}
                disabled={busy}
                onChange={(event) => setLessonId(event.target.value)}
              >
                <option value="">Selecione uma aula</option>
                {catalog.data?.lessons.map((lesson) => (
                  <option key={lesson.id} value={lesson.id}>
                    {lesson.title} · v{lesson.version}
                  </option>
                ))}
              </select>
            </label>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void upload();
              }}
              className="space-y-3"
            >
              <label className="block text-sm">
                Arquivo oficial
                <input
                  ref={fileInput}
                  className="support-input mt-2"
                  type="file"
                  accept="application/pdf,text/plain"
                  disabled={busy}
                  onChange={(event) => setFile(event.target.files?.[0] ?? null)}
                />
              </label>
              <p className="text-xs text-muted-foreground">
                Até 20 MiB e 200 páginas. PDF sem texto pede complementação. O arquivo permanece
                privado.
              </p>
              <Button disabled={busy || !lessonId || !file}>Enviar e extrair material</Button>
            </form>
            <Button variant="outline" disabled={busy} onClick={refresh}>
              Atualizar materiais e índice
            </Button>
            <ul className="space-y-3">
              {catalog.data?.materials
                .filter((material) => !lessonId || material.lessonId === lessonId)
                .map((material) => (
                  <li className="rounded-lg border border-border p-3 text-sm" key={material.id}>
                    <p className="font-medium">{materialLabels[material.extractionStatus]}</p>
                    <p>
                      {material.mimeType} · {material.sizeBytes.toLocaleString("pt-BR")} bytes ·
                      aula v{material.lessonVersion}
                    </p>
                    {material.extractionStatus === "needs_content" && (
                      <p className="mt-2">
                        Cadastre o texto ou a transcrição na aula, ou envie um novo arquivo textual.
                      </p>
                    )}
                    <div className="mt-2 flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => void materialAction(material.id, false)}
                      >
                        Baixar arquivo privado
                      </Button>
                      {["pending", "failed"].includes(material.extractionStatus) && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() => void extract(material.id)}
                        >
                          Solicitar extração
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => {
                          if (
                            window.confirm(
                              "Remover este material das fontes oficiais? O arquivo será conservado no histórico privado.",
                            )
                          )
                            void materialAction(material.id, true);
                        }}
                      >
                        Remover fonte
                      </Button>
                    </div>
                  </li>
                ))}
            </ul>
          </div>
        )}
      </Panel>
      {courseId && (
        <Panel title="Índice semântico do curso">
          <p className="mb-3 text-sm text-muted-foreground">
            A nova versão só substitui o índice anterior após terminar. A busca depende da
            configuração e das permissões vigentes.
          </p>
          <Button disabled={busy || !index} onClick={() => void buildIndex()}>
            Construir índice do curso
          </Button>
          {index?.indexes.length ? (
            <ul className="mt-3 space-y-3 text-sm">
              {index.indexes.map((item) => (
                <li key={item.id} className="break-words">
                  {item.active
                    ? "Índice ativo persistido"
                    : item.status === "building"
                      ? "Índice em construção"
                      : "Versão anterior"}{" "}
                  · {item.model} · {item.dimension} dimensões
                  <AiJobStatus jobId={item.jobId} onFinished={refresh} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-sm">Nenhum índice registrado neste curso.</p>
          )}
        </Panel>
      )}
      {jobs.map((jobId) => (
        <AiJobStatus key={jobId} jobId={jobId} onFinished={refresh} />
      ))}
      {role === "admin" && (
        <Panel title="Base de ajuda oficial">
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              disabled={busy}
              onClick={() =>
                setDraft({
                  id: crypto.randomUUID(),
                  revision: 0,
                  slug: "",
                  title: "",
                  body: "",
                  tags: [],
                  status: "draft",
                })
              }
            >
              Novo artigo oficial
            </Button>
            <Button variant="outline" onClick={() => void loadArticles()}>
              Atualizar artigos
            </Button>
          </div>
          <ul className="my-4 space-y-2">
            {articles.map((article) => (
              <li
                className="flex flex-wrap items-center justify-between gap-2 text-sm"
                key={article.id}
              >
                <span>
                  {article.title} · {article.status === "published" ? "Publicado" : "Rascunho"} ·
                  revisão {article.revision}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    if (!draft || window.confirm("Substituir o artigo aberto pelo texto salvo?"))
                      setDraft(article);
                  }}
                >
                  Editar artigo
                </Button>
              </li>
            ))}
          </ul>
          {articleCursor && (
            <Button variant="outline" onClick={() => void loadArticles(articleCursor)}>
              Mais artigos
            </Button>
          )}
          {draft && (
            <form
              className="space-y-3"
              onSubmit={(event) => {
                event.preventDefault();
                void saveArticle();
              }}
            >
              <label className="block text-sm">
                Título do artigo
                <input
                  className="support-input mt-2"
                  value={draft.title}
                  maxLength={300}
                  required
                  onChange={(event) => setDraft({ ...draft, title: event.target.value })}
                />
              </label>
              <label className="block text-sm">
                Endereço do artigo
                <input
                  className="support-input mt-2"
                  value={draft.slug}
                  maxLength={150}
                  required
                  pattern="[a-z0-9]+(-[a-z0-9]+)*"
                  onChange={(event) => setDraft({ ...draft, slug: event.target.value })}
                />
              </label>
              <label className="block text-sm">
                Texto oficial do artigo
                <textarea
                  className="support-input mt-2 min-h-48"
                  value={draft.body}
                  maxLength={40000}
                  required
                  onChange={(event) => setDraft({ ...draft, body: event.target.value })}
                />
              </label>
              <label className="block text-sm">
                Publicação do artigo
                <select
                  className="support-input mt-2"
                  value={draft.status}
                  onChange={(event) =>
                    setDraft({ ...draft, status: event.target.value as "draft" | "published" })
                  }
                >
                  <option value="draft">Rascunho</option>
                  <option value="published">Publicado na ajuda oficial</option>
                </select>
              </label>
              <Button disabled={busy}>Salvar artigo</Button>
              <p className="text-xs text-muted-foreground">
                Salvar como publicado disponibiliza o texto para a ajuda oficial. Conflitos
                preservam sua edição para comparação.
              </p>
            </form>
          )}
        </Panel>
      )}
    </div>
  );
}
