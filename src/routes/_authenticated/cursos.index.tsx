import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Search, Play, ArrowRight } from "lucide-react";
import { useMemo, useState } from "react";
import { AppShell, Page } from "@/components/vyron/AppShell";
import { getNorkutCatalog } from "@/lib/norkut.functions";
import { byOrder } from "@/lib/norkut-model";
import { meta } from "@/components/vyron/meta";

export const Route = createFileRoute("/_authenticated/cursos/")({
  head: () => meta("Escola Norkut", "Explore os cursos publicados da VYRON Academy."),
  component: Cursos,
});

function Cursos() {
  const { data, isPending, error } = useQuery({
    queryKey: ["norkut-catalog"],
    queryFn: () => getNorkutCatalog(),
  });
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const courses = useMemo(
    () =>
      (data?.courses ?? [])
        .filter(
          (c) =>
            c.published &&
            (category === "all" || c.category_id === category) &&
            c.title.toLocaleLowerCase("pt-BR").includes(search.trim().toLocaleLowerCase("pt-BR")),
        )
        .sort(byOrder),
    [data, search, category],
  );
  const featured = courses.find((c) => c.featured) ?? courses[0];
  const groups = [...(data?.categories ?? [])]
    .sort(byOrder)
    .map((c) => ({ ...c, courses: courses.filter((course) => course.category_id === c.id) }))
    .filter((c) => c.courses.length);
  return (
    <AppShell role="aluno">
      <Page>
        <div className="norkut-catalog">
          {featured && (
            <section
              className="norkut-hero"
              style={{
                backgroundImage: `linear-gradient(90deg, #080808 4%, rgba(8,8,8,.9) 38%, rgba(8,8,8,.12) 100%), url("${featured.banner_url || featured.cover_url || ""}")`,
              }}
            >
              <div className="norkut-hero-copy">
                <p className="norkut-eyebrow">ESCOLA NORKUT · EM DESTAQUE</p>
                <h1>{featured.title}</h1>
                <p>{featured.description}</p>
                <Link
                  className="norkut-hero-action"
                  to="/cursos/$slug"
                  params={{ slug: featured.slug }}
                >
                  <Play size={18} fill="currentColor" /> Explorar curso
                </Link>
              </div>
            </section>
          )}
          <div className="norkut-tools">
            <div>
              <p className="norkut-eyebrow">APRENDA NO SEU RITMO</p>
              <h2>Explore o catálogo</h2>
            </div>
            <label className="norkut-search">
              <Search size={18} />
              <span className="sr-only">Buscar cursos por nome</span>
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar pelo nome do curso"
              />
            </label>
          </div>
          <div className="norkut-filters" aria-label="Filtrar por tema">
            <button
              className={category === "all" ? "active" : ""}
              onClick={() => setCategory("all")}
            >
              Todos
            </button>
            {data?.categories.map((c) => (
              <button
                key={c.id}
                className={category === c.id ? "active" : ""}
                onClick={() => setCategory(c.id)}
              >
                {c.name}
              </button>
            ))}
          </div>
          {isPending && <p role="status">Carregando cursos…</p>}
          {error && <p role="alert">Não foi possível carregar os cursos: {error.message}</p>}
          {!isPending && !error && groups.length === 0 && (
            <div className="norkut-empty">
              {search || category !== "all"
                ? "Nenhum curso encontrado para esta busca."
                : "Ainda não há cursos publicados."}
            </div>
          )}
          {groups.map((group) => (
            <section key={group.id} className="norkut-row">
              <div className="norkut-row-heading">
                <h2>{group.name}</h2>
                <span>
                  {group.courses.length} {group.courses.length === 1 ? "curso" : "cursos"}
                </span>
              </div>
              <div className="norkut-rail">
                {group.courses.map((course) => (
                  <Link
                    to="/cursos/$slug"
                    params={{ slug: course.slug }}
                    className="norkut-tile"
                    key={course.id}
                  >
                    <div className="norkut-cover">
                      {course.cover_url ? (
                        <img src={course.cover_url} alt="" loading="lazy" />
                      ) : (
                        <span>
                          VYRON
                          <br />
                          ACADEMY
                        </span>
                      )}
                      <span className="norkut-tile-play">
                        <ArrowRight size={19} />
                      </span>
                    </div>
                    <h3>{course.title}</h3>
                    <p>{course.description}</p>
                  </Link>
                ))}
              </div>
            </section>
          ))}
        </div>
      </Page>
    </AppShell>
  );
}
