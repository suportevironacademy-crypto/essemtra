import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Plus, Save, ImageUp } from "lucide-react";
import { AppShell, Page } from "@/components/vyron/AppShell";
import { getNorkutCatalog, saveNorkutItem } from "@/lib/norkut.functions";
import { byOrder, type Category, type Course, type Lesson, type Module } from "@/lib/norkut-model";
import { supabase } from "@/integrations/supabase/client";
import { meta } from "@/components/vyron/meta";

export const Route = createFileRoute("/_authenticated/admin/cursos")({
  head: () => meta("Escola Norkut · Administração", "Gerencie o catálogo de cursos."),
  component: AdminCourses,
});

const emptyCourse = (category_id: string): Course => ({
  id: "",
  category_id,
  title: "",
  slug: "",
  description: "",
  cover_url: null,
  banner_url: null,
  sort_order: 0,
  featured: false,
  published: false,
});
const slugify = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

function AdminCourses() {
  const { data, isPending, error } = useQuery({
    queryKey: ["norkut-catalog"],
    queryFn: () => getNorkutCatalog(),
  });
  const qc = useQueryClient();
  const [active, setActive] = useState<string | null>(null);
  const [course, setCourse] = useState<Course | null>(null);
  const [category, setCategory] = useState<Category | null>(null);
  const [module, setModule] = useState<Module | null>(null);
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [preview, setPreview] = useState<Record<string, string>>({});
  const selected = data?.courses.find((c) => c.id === active);

  async function save(
    kind: "category" | "course" | "module" | "lesson",
    value: Category | Course | Module | Lesson,
  ) {
    setBusy(true);
    setMessage("");
    try {
      const payload = { ...value, id: value.id || undefined };
      if (kind === "category") await saveNorkutItem({ data: { kind, value: payload as Category } });
      if (kind === "course") await saveNorkutItem({ data: { kind, value: payload as Course } });
      if (kind === "module") await saveNorkutItem({ data: { kind, value: payload as Module } });
      if (kind === "lesson") await saveNorkutItem({ data: { kind, value: payload as Lesson } });
      await qc.invalidateQueries({ queryKey: ["norkut-catalog"] });
      setMessage("Alterações salvas.");
      if (kind === "course") setCourse(null);
      if (kind === "category") setCategory(null);
      if (kind === "module") setModule(null);
      if (kind === "lesson") setLesson(null);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Não foi possível salvar.");
    } finally {
      setBusy(false);
    }
  }

  async function upload(file: File, field: "cover_url" | "banner_url") {
    if (!course) return;
    if (
      !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
      file.size > 5 * 1024 * 1024
    ) {
      setMessage("Use JPG, PNG ou WebP de até 5 MB.");
      return;
    }
    const local = URL.createObjectURL(file);
    setPreview((p) => ({ ...p, [field]: local }));
    setBusy(true);
    setMessage("Enviando imagem…");
    try {
      const dimensions = await new Promise<{ width: number; height: number }>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve({ width: img.width, height: img.height });
        img.onerror = reject;
        img.src = local;
      });
      if (Math.abs(dimensions.width / dimensions.height - 16 / 9) > 0.03)
        throw new Error("A imagem deve ter proporção 16:9. Tamanho recomendado: 1280×720.");
      const path = `${crypto.randomUUID()}.${file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg"}`;
      const result = await supabase.storage
        .from("norkut-media")
        .upload(path, file, { contentType: file.type });
      if (result.error) throw result.error;
      const { data } = supabase.storage.from("norkut-media").getPublicUrl(path);
      setCourse((c) => (c ? { ...c, [field]: data.publicUrl } : c));
      setMessage("Imagem enviada. Salve o curso para aplicar.");
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Falha no envio.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppShell role="admin">
      <Page>
        <div className="norkut-admin">
          <header>
            <p className="norkut-eyebrow">VYRON ACADEMY</p>
            <h1>Escola Norkut</h1>
            <p>Organize temas, cursos, módulos, aulas e destaques do catálogo.</p>
          </header>
          {message && (
            <p role="status" className="norkut-message">
              {message}
            </p>
          )}
          {isPending && <p>Carregando catálogo…</p>}
          {error && <p role="alert">Não foi possível carregar o catálogo: {error.message}</p>}
          {data && (
            <div className="norkut-admin-layout">
              <aside className="norkut-admin-list">
                <div className="norkut-admin-list-head">
                  <h2>Temas</h2>
                  <button
                    onClick={() =>
                      setCategory({ id: "", name: "", sort_order: data.categories.length })
                    }
                  >
                    <Plus size={16} /> Novo
                  </button>
                </div>
                {[...data.categories].sort(byOrder).map((cat) => (
                  <div key={cat.id} className="norkut-admin-group">
                    <button
                      className="norkut-admin-category"
                      onClick={() => setCategory({ ...cat })}
                    >
                      {cat.name} <span>Editar</span>
                    </button>
                    {data.courses
                      .filter((c) => c.category_id === cat.id)
                      .sort(byOrder)
                      .map((c) => (
                        <button
                          key={c.id}
                          className={
                            active === c.id ? "norkut-admin-course active" : "norkut-admin-course"
                          }
                          onClick={() => {
                            setActive(c.id);
                            setCourse({ ...c });
                            setPreview({});
                          }}
                        >
                          {c.title}
                          <small>{c.published ? "Publicado" : "Rascunho"}</small>
                        </button>
                      ))}
                  </div>
                ))}
                <button
                  className="norkut-admin-add"
                  disabled={!data.categories.length}
                  onClick={() => {
                    const first = data.categories[0];
                    if (!first) return;
                    setActive(null);
                    setCourse(emptyCourse(first.id));
                    setPreview({});
                  }}
                >
                  <Plus size={17} /> Novo curso
                </button>
                {!data.categories.length && <p>Crie um tema para cadastrar o primeiro curso.</p>}
              </aside>
              <div className="norkut-admin-editor">
                {category && (
                  <form
                    className="norkut-admin-panel"
                    onSubmit={(e: FormEvent) => {
                      e.preventDefault();
                      void save("category", category);
                    }}
                  >
                    <h2>{category.id ? "Editar tema" : "Novo tema"}</h2>
                    <div className="norkut-form-grid">
                      <label>
                        Nome
                        <input
                          required
                          maxLength={80}
                          value={category.name}
                          onChange={(e) => setCategory({ ...category, name: e.target.value })}
                        />
                      </label>
                      <label>
                        Ordem
                        <input
                          type="number"
                          min={0}
                          value={category.sort_order}
                          onChange={(e) =>
                            setCategory({ ...category, sort_order: Number(e.target.value) })
                          }
                        />
                      </label>
                    </div>
                    <button className="norkut-save" disabled={busy}>
                      <Save size={16} /> Salvar tema
                    </button>
                  </form>
                )}
                {course && (
                  <form
                    className="norkut-admin-panel"
                    onSubmit={(e: FormEvent) => {
                      e.preventDefault();
                      void save("course", course);
                    }}
                  >
                    <h2>{course.id ? "Editar curso" : "Novo curso"}</h2>
                    <div className="norkut-form-grid">
                      <label>
                        Nome
                        <input
                          required
                          maxLength={120}
                          value={course.title}
                          onChange={(e) =>
                            setCourse({
                              ...course,
                              title: e.target.value,
                              slug: course.id ? course.slug : slugify(e.target.value),
                            })
                          }
                        />
                      </label>
                      <label>
                        Identificador (URL)
                        <input
                          required
                          pattern="[a-z0-9]+(-[a-z0-9]+)*"
                          value={course.slug}
                          onChange={(e) => setCourse({ ...course, slug: slugify(e.target.value) })}
                        />
                      </label>
                      <label>
                        Tema
                        <select
                          value={course.category_id}
                          onChange={(e) => setCourse({ ...course, category_id: e.target.value })}
                        >
                          {data.categories.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Ordem
                        <input
                          type="number"
                          min={0}
                          value={course.sort_order}
                          onChange={(e) =>
                            setCourse({ ...course, sort_order: Number(e.target.value) })
                          }
                        />
                      </label>
                      <label className="wide">
                        Descrição
                        <textarea
                          maxLength={2000}
                          rows={3}
                          value={course.description}
                          onChange={(e) => setCourse({ ...course, description: e.target.value })}
                        />
                      </label>
                    </div>
                    <div className="norkut-upload-grid">
                      {(["cover_url", "banner_url"] as const).map((field) => (
                        <label key={field} className="norkut-upload">
                          <strong>
                            {field === "cover_url" ? "Capa 16:9" : "Banner de destaque 16:9"}
                          </strong>
                          <div className="norkut-upload-preview">
                            {preview[field] || course[field] ? (
                              <img
                                src={preview[field] || course[field] || ""}
                                alt="Prévia da imagem"
                              />
                            ) : (
                              <ImageUp size={26} />
                            )}
                          </div>
                          <span>Recomendado: 1280×720 · JPG, PNG ou WebP · até 5 MB</span>
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) void upload(file, field);
                            }}
                          />
                        </label>
                      ))}
                    </div>
                    <div className="norkut-checks">
                      <label>
                        <input
                          type="checkbox"
                          checked={course.featured}
                          onChange={(e) => setCourse({ ...course, featured: e.target.checked })}
                        />{" "}
                        Curso em destaque
                      </label>
                      <label>
                        <input
                          type="checkbox"
                          checked={course.published}
                          onChange={(e) => setCourse({ ...course, published: e.target.checked })}
                        />{" "}
                        Publicado para alunos
                      </label>
                    </div>
                    <button className="norkut-save" disabled={busy}>
                      <Save size={16} /> Salvar curso
                    </button>
                  </form>
                )}
                {selected && (
                  <div className="norkut-admin-panel">
                    <div className="norkut-admin-list-head">
                      <h2>Módulos e aulas · {selected.title}</h2>
                      <button
                        onClick={() =>
                          setModule({
                            id: "",
                            course_id: selected.id,
                            title: "",
                            sort_order: data.modules.filter((m) => m.course_id === selected.id)
                              .length,
                          })
                        }
                      >
                        <Plus size={16} /> Módulo
                      </button>
                    </div>
                    {data.modules
                      .filter((m) => m.course_id === selected.id)
                      .sort(byOrder)
                      .map((m) => (
                        <div className="norkut-admin-module" key={m.id}>
                          <div>
                            <strong>{m.title}</strong>
                            <span>Ordem {m.sort_order}</span>
                            <button onClick={() => setModule({ ...m })}>Editar</button>
                            <button
                              onClick={() =>
                                setLesson({
                                  id: "",
                                  module_id: m.id,
                                  title: "",
                                  description: "",
                                  video_url: null,
                                  duration_minutes: 0,
                                  sort_order: data.lessons.filter((l) => l.module_id === m.id)
                                    .length,
                                })
                              }
                            >
                              + Aula
                            </button>
                          </div>
                          {data.lessons
                            .filter((l) => l.module_id === m.id)
                            .sort(byOrder)
                            .map((l) => (
                              <button
                                className="norkut-admin-lesson"
                                key={l.id}
                                onClick={() => setLesson({ ...l })}
                              >
                                {l.sort_order + 1}. {l.title} · {l.duration_minutes} min
                              </button>
                            ))}
                        </div>
                      ))}
                    {module && (
                      <form
                        className="norkut-inline-form"
                        onSubmit={(e) => {
                          e.preventDefault();
                          void save("module", module);
                        }}
                      >
                        <h3>{module.id ? "Editar módulo" : "Novo módulo"}</h3>
                        <label>
                          Nome
                          <input
                            required
                            value={module.title}
                            onChange={(e) => setModule({ ...module, title: e.target.value })}
                          />
                        </label>
                        <label>
                          Ordem
                          <input
                            type="number"
                            min={0}
                            value={module.sort_order}
                            onChange={(e) =>
                              setModule({ ...module, sort_order: Number(e.target.value) })
                            }
                          />
                        </label>
                        <button className="norkut-save" disabled={busy}>
                          Salvar módulo
                        </button>
                      </form>
                    )}
                    {lesson && (
                      <form
                        className="norkut-inline-form"
                        onSubmit={(e) => {
                          e.preventDefault();
                          void save("lesson", lesson);
                        }}
                      >
                        <h3>{lesson.id ? "Editar aula" : "Nova aula"}</h3>
                        <label>
                          Nome
                          <input
                            required
                            value={lesson.title}
                            onChange={(e) => setLesson({ ...lesson, title: e.target.value })}
                          />
                        </label>
                        <label>
                          Descrição
                          <textarea
                            value={lesson.description}
                            onChange={(e) => setLesson({ ...lesson, description: e.target.value })}
                          />
                        </label>
                        <label>
                          URL do vídeo
                          <input
                            type="url"
                            value={lesson.video_url ?? ""}
                            onChange={(e) =>
                              setLesson({ ...lesson, video_url: e.target.value || null })
                            }
                          />
                        </label>
                        <label>
                          Duração (min)
                          <input
                            type="number"
                            min={0}
                            max={600}
                            value={lesson.duration_minutes}
                            onChange={(e) =>
                              setLesson({ ...lesson, duration_minutes: Number(e.target.value) })
                            }
                          />
                        </label>
                        <label>
                          Ordem
                          <input
                            type="number"
                            min={0}
                            value={lesson.sort_order}
                            onChange={(e) =>
                              setLesson({ ...lesson, sort_order: Number(e.target.value) })
                            }
                          />
                        </label>
                        <button className="norkut-save" disabled={busy}>
                          Salvar aula
                        </button>
                      </form>
                    )}
                  </div>
                )}
                {!course && !category && !selected && (
                  <div className="norkut-admin-panel">Selecione um curso ou crie um novo.</div>
                )}
              </div>
            </div>
          )}
        </div>
      </Page>
    </AppShell>
  );
}
