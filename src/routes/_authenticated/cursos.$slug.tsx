import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Play, Clock3, ChevronLeft } from "lucide-react";
import { AppShell, Page } from "@/components/vyron/AppShell";
import { getNorkutCatalog } from "@/lib/norkut.functions";
import { byOrder } from "@/lib/norkut-model";
import { meta } from "@/components/vyron/meta";

export const Route = createFileRoute("/_authenticated/cursos/$slug")({
  head: () => meta("Curso · Escola Norkut", "Módulos e aulas da Escola Norkut."),
  component: CourseDetail,
});

function CourseDetail() {
  const { slug } = Route.useParams();
  const { data, isPending, error } = useQuery({
    queryKey: ["norkut-catalog"],
    queryFn: () => getNorkutCatalog(),
  });
  const course = data?.courses.find((c) => c.slug === slug && c.published);
  const modules = (data?.modules ?? []).filter((m) => m.course_id === course?.id).sort(byOrder);
  return (
    <AppShell role="aluno">
      <Page>
        <div className="norkut-catalog norkut-detail">
          <Link to="/cursos" className="norkut-back">
            <ChevronLeft size={16} /> Voltar ao catálogo
          </Link>
          {isPending && <p>Carregando curso…</p>}
          {error && <p role="alert">Não foi possível carregar o curso: {error.message}</p>}
          {!isPending && !error && !course && <p>Curso não encontrado ou indisponível.</p>}
          {course && (
            <>
              <header className="norkut-detail-hero">
                <div className="norkut-detail-image">
                  {course.cover_url && <img src={course.cover_url} alt="" />}
                </div>
                <div>
                  <p className="norkut-eyebrow">ESCOLA NORKUT</p>
                  <h1>{course.title}</h1>
                  <p>{course.description}</p>
                  <span>
                    {modules.length} {modules.length === 1 ? "módulo" : "módulos"}
                  </span>
                </div>
              </header>
              <h2>Conteúdo do curso</h2>
              {modules.length === 0 && <p>Os módulos deste curso serão publicados em breve.</p>}
              {modules.map((module) => (
                <section className="norkut-module" key={module.id}>
                  <h3>{module.title}</h3>
                  <ol>
                    {(data?.lessons ?? [])
                      .filter((l) => l.module_id === module.id)
                      .sort(byOrder)
                      .map((lesson) => (
                        <li key={lesson.id}>
                          <span className="norkut-lesson-icon">
                            <Play size={15} />
                          </span>
                          <div>
                            <strong>{lesson.title}</strong>
                            <p>{lesson.description}</p>
                          </div>
                          <span className="norkut-duration">
                            <Clock3 size={14} /> {lesson.duration_minutes} min
                          </span>
                          {lesson.video_url && (
                            <a
                              href={lesson.video_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label={`Abrir aula ${lesson.title}`}
                            >
                              Assistir
                            </a>
                          )}
                        </li>
                      ))}
                  </ol>
                </section>
              ))}
            </>
          )}
        </div>
      </Page>
    </AppShell>
  );
}
