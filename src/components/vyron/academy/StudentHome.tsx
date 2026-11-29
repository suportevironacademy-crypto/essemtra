import { useMemo } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  Play,
  BookOpen,
  Brain,
  CalendarCheck,
  ClipboardCheck,
  Headphones,
  LineChart,
  Compass,
  Heart,
  Award,
  Users,
  Radio,
  Flame,
  ChevronRight,
} from "lucide-react";
import { AppShell } from "../AppShell";
import { useAccount } from "../AuthProvider";
import { useAcademyCatalog } from "@/hooks/useAcademyCatalog";
import {
  getEssentraDashboardFn,
  listLiveClassesFn,
  getAppearanceFn,
  type LiveClassView,
} from "@/lib/essentra.functions";
import { progressFor } from "./StudentCatalog";
import { Button } from "@/components/ui/button";

type Dashboard = Awaited<ReturnType<typeof getEssentraDashboardFn>>;
type DashboardData = Extract<Dashboard, { ok: true }>["data"];

function useStudentDashboard() {
  const { account } = useAccount();
  const result = useQuery({
    queryKey: ["essentra-dashboard", account?.id],
    enabled: !!account,
    retry: false,
    queryFn: async () => {
      const response = await getEssentraDashboardFn({ data: {} });
      if (!response.ok) throw new Error(response.message);
      return response.data;
    },
  });
  return {
    data: result.data ?? null,
    loading: result.isFetching,
    error: result.error?.message ?? null,
  };
}

/** Placeholder module cover gradients, replaced by admin-uploaded covers. */
const moduleThemes = [
  "linear-gradient(135deg, #3d0a0f 0%, #101010 70%)",
  "linear-gradient(135deg, #65080d 0%, #1a0507 70%)",
  "linear-gradient(135deg, #4a0c12 0%, #0d0d0d 70%)",
  "linear-gradient(135deg, #571016 0%, #141414 70%)",
  "linear-gradient(135deg, #3f090e 0%, #171717 70%)",
  "linear-gradient(135deg, #2e0609 0%, #101010 70%)",
];

const shortcuts = [
  { label: "Continuar de onde parei", icon: Play, to: "/cursos" },
  { label: "Exercícios Práticos", icon: ClipboardCheck, to: "/avaliacoes" },
  { label: "Meus Resultados", icon: LineChart, to: "/progresso" },
  { label: "Certificado", icon: Award, to: "/certificados" },
];

const featureCards = [
  {
    title: "Certificado",
    body: "Conclua o curso e receba seu certificado.",
    icon: Award,
    to: "/certificados",
  },
  {
    title: "Aulas ao Vivo",
    body: "Participe das aulas ao vivo com Murilo Uckerman.",
    icon: Radio,
    to: "/aulas-ao-vivo",
  },
];

/** Live-class card using real schedule data; AO VIVO only inside the window. */
function NextLiveClassCard() {
  const live = useQuery({
    queryKey: ["essentra-live"],
    queryFn: () => listLiveClassesFn({ data: {} }),
  });
  const classes: LiveClassView[] = live.data?.ok ? live.data.data : [];
  const next =
    classes.find((c) => c.state === "live") ??
    classes.find((c) => c.state === "scheduled");
  return (
    <section className="essentra-panel" aria-label="Próxima aula ao vivo">
      <div className="essentra-panel-head">
        <h3 className="flex items-center gap-2">
          <Radio className="h-4 w-4 text-primary" />
          Próxima Aula ao Vivo
        </h3>
        {next?.state === "live" && (
          <span className="inline-flex items-center gap-1 rounded-full bg-primary px-2 py-0.5 text-[10px] font-bold uppercase text-primary-foreground">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" /> Ao vivo
          </span>
        )}
      </div>
      {live.isLoading ? (
        <p className="text-xs essentra-muted">Carregando…</p>
      ) : next ? (
        <div className="space-y-2">
          <p className="text-sm font-semibold">{next.title}</p>
          {next.startsAt && (
            <p className="text-xs essentra-muted">
              {new Date(next.startsAt).toLocaleString("pt-BR", {
                weekday: "short",
                day: "2-digit",
                month: "short",
                hour: "2-digit",
                minute: "2-digit",
              })}
            </p>
          )}
          <Button asChild className="essentra-btn essentra-btn-primary w-full h-auto py-2">
            {next.state === "live" ? (
              <Link to="/sala/$id" params={{ id: next.lessonId }}>
                Participar agora
              </Link>
            ) : (
              <Link to="/aulas-ao-vivo">Ver detalhes e lembrar-me</Link>
            )}
          </Button>
        </div>
      ) : (
        <p className="text-xs essentra-muted">
          Nenhuma aula ao vivo agendada. Fique atenta ao calendário.
        </p>
      )}
    </section>
  );
}

export function StudentHome() {
  const { account } = useAccount();
  const catalog = useAcademyCatalog({ limit: 20 });
  const dashboard = useStudentDashboard();
  const appearance = useQuery({
    queryKey: ["essentra-appearance"],
    enabled: !!account,
    queryFn: () => getAppearanceFn({ data: {} }),
  });

  const primaryCourse = useMemo(() => {
    const courses = catalog.data?.courses ?? [];
    // Curso principal: matrícula ativa com maior progresso parcial
    return (
      courses.find((course) => {
        const p = progressFor(catalog.data!, course.id, account?.id ?? "");
        return (p.percent ?? 0) > 0 && (p.percent ?? 0) < 100;
      }) ?? courses[0]
    );
  }, [catalog.data, account?.id]);

  const progress = primaryCourse
    ? progressFor(catalog.data!, primaryCourse.id, account?.id ?? "")
    : null;

  const modules = useMemo(() => {
    if (!primaryCourse || !catalog.data) return [];
    const lessons = catalog.data.lessons.filter(
      (l) => l.courseId === primaryCourse.id && l.status === "published",
    );
    return catalog.data.modules
      .filter((m) => lessons.some((l) => l.moduleId === m.id))
      .sort((a, b) => a.position - b.position)
      .map((m) => {
        const mL = lessons.filter((l) => l.moduleId === m.id);
        const done = mL.filter((l) =>
          catalog.data!.progress.some(
            (p) =>
              p.userId === account?.id &&
              p.lessonId === l.id &&
              p.version === l.version &&
              p.completedAt,
          ),
        ).length;
        return {
          module: m,
          total: mL.length,
          done,
          percent: mL.length ? Math.round((done * 100) / mL.length) : 0,
        };
      });
  }, [primaryCourse, catalog.data, account?.id]);

  const currentModule = modules.find((m) => m.percent < 100) ?? modules.at(-1);

  return (
    <AppShell role="aluno">
      <div className="essentra-app p-4 lg:p-6 space-y-6 max-w-[1600px] mx-auto">
        {/* Hero banner — curso principal, identidade ESSENTRA premium */}
        <section className="essentra-hero" aria-label="Curso principal">
          <div
            className="essentra-hero-bg"
            style={
              appearance.data?.ok && appearance.data.data.heroBannerUrl
                ? {
                    backgroundImage: `url(${appearance.data.data.heroBannerUrl})`,
                  }
                : { background: "linear-gradient(135deg, var(--es-black), var(--es-red-deep))" }
            }
          />
          <div className="essentra-hero-overlay" />
          <div className="essentra-hero-content">
            <span className="essentra-eyebrow">Curso principal</span>
            <h1>{primaryCourse?.title ?? "Seu curso"}</h1>
            <p>{primaryCourse?.description || "Sua jornada de reconstrução começa aqui."}</p>
            <div className="essentra-hero-meta">
              <span>{currentModule ? `Módulo ${String(currentModule.module.position + 1).padStart(2, "0")}` : "Início"}</span>
              <span aria-hidden>·</span>
              <span>{progress?.total ? `${progress.total} aulas` : "Carregando…"}</span>
            </div>
            <div className="essentra-hero-actions">
              <Button asChild className="essentra-btn essentra-btn-primary h-auto py-2.5">
                <Link
                  to={
                    dashboard.data?.nextLesson
                      ? "/aula/$id"
                      : "/cursos/$slug"
                  }
                  params={
                    dashboard.data?.nextLesson
                      ? { id: dashboard.data.nextLesson.lessonId }
                      : primaryCourse
                        ? { slug: primaryCourse.slug }
                        : { slug: "" }
                  }
                >
                  <Play />
                  {dashboard.data?.nextLesson ? "Continuar Aula" : "Começar agora"}
                </Link>
              </Button>
            </div>
            {progress && progress.percent !== null && (
              <div className="essentra-hero-progress">
                <div className="essentra-hero-progress-bar">
                  <div
                    className="essentra-hero-progress-fill"
                    style={{ width: `${progress.percent}%` }}
                  />
                </div>
                <span>{progress.percent}%</span>
              </div>
            )}
          </div>
        </section>

        {/* Atalhos rápidos */}
        <section aria-label="Atalhos rápidos">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
            {shortcuts.map(({ label, icon: Icon, to }) => (
              <Link
                key={label}
                to={to as never}
                className="essentra-panel items-center justify-center gap-2 text-center !p-4 hover:border-primary/40 transition-colors"
              >
                <span className="essentra-stat-icon">
                  <Icon />
                </span>
                <span className="text-xs leading-tight">{label}</span>
              </Link>
            ))}
          </div>
        </section>

        <div className="essentra-grid-2">
          <div className="min-w-0 space-y-6">
            {/* Trilha do curso */}
            <section className="essentra-rail-section !mt-0" aria-label="Trilha do curso">
              <div className="essentra-rail-head">
                <h2>
                  Trilha do Curso — Método <span className="text-primary">RECOMEÇO</span>
                </h2>
                <Link to="/cursos" className="essentra-link">
                  Ver todos os módulos <ChevronRight className="inline h-3 w-3" />
                </Link>
              </div>
              <div className="essentra-rail">
                {modules.map(({ module, total, done, percent }, i) => {
                  const isCurrent = currentModule?.module.id === module.id;
                  const complete = percent === 100;
                  return (
                    <article
                      key={module.id}
                      className="essentra-module-card"
                      style={isCurrent ? { borderColor: "var(--primary)" } : undefined}
                    >
                      <div className="essentra-module-thumb" style={{ background: moduleThemes[i % moduleThemes.length] }}>
                        <span
                          className={`essentra-module-status ${complete ? "is-complete" : ""}`}
                        >
                          {complete ? "Concluído" : isCurrent ? "Em andamento" : `${total} aulas`}
                        </span>
                      </div>
                      <div className="essentra-module-body">
                        <p className="essentra-eyebrow !text-[10px]">
                          Módulo {String(module.position + 1).padStart(2, "0")}
                        </p>
                        <h3>{module.title}</h3>
                        <div className="essentra-module-meta">
                          <span>{done}/{total} aulas</span>
                          {complete && <span className="text-primary font-semibold">✓</span>}
                        </div>
                        <div className="essentra-module-progress">
                          <div
                            className="essentra-module-progress-fill"
                            style={{ width: `${percent}%` }}
                          />
                        </div>
                      </div>
                    </article>
                  );
                })}
                {!modules.length && (
                  <p className="essentra-muted text-sm">
                    {catalog.loading ? "Carregando módulos…" : "Nenhum módulo publicado ainda."}
                  </p>
                )}
              </div>
            </section>

            {/* Cards de recursos */}
            <section aria-label="Recursos">
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {featureCards.map(({ title, body, icon: Icon, to }) => (
                  <Link
                    key={title}
                    to={to as never}
                    className="essentra-panel gap-3 hover:border-primary/40 transition-colors"
                  >
                    <span className="essentra-stat-icon">
                      <Icon />
                    </span>
                    <h3 className="text-sm font-semibold">{title}</h3>
                    <p className="text-xs essentra-muted">{body}</p>
                  </Link>
                ))}
              </div>
            </section>
          </div>

          {/* Coluna direita */}
          <aside className="space-y-4">
            {/* EVA */}
            <section className="essentra-panel" aria-label="EVA — Assistente Emocional">
              <div className="essentra-panel-head">
                <h3 className="flex items-center gap-2">
                  <Brain className="h-5 w-5 text-primary" />
                  EVA
                </h3>
              </div>
              <p className="text-xs essentra-muted">Sua Assistente Emocional com IA</p>
              <p className="text-xs essentra-muted">
                Tire dúvidas, receba reflexões, exercícios personalizados e orientação da sua
                jornada.
              </p>
              <Button asChild className="essentra-btn essentra-btn-primary w-full h-auto py-2.5">
                <Link to="/eva">Conversar com a EVA</Link>
              </Button>
            </section>

            {/* Minha Jornada */}
            <section className="essentra-panel" aria-label="Minha Jornada">
              <div className="essentra-panel-head">
                <h3>Minha Jornada</h3>
                <Link to="/minha-jornada" className="essentra-link text-xs">
                  Acompanhar
                </Link>
              </div>
              <p className="text-xs essentra-muted">Acompanhe sua evolução emocional.</p>
              <div className="grid grid-cols-[auto_1fr] gap-4 items-center">
                <div className="relative h-24 w-24 shrink-0">
                  <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
                    <circle cx="50" cy="50" r="40" className="fill-none stroke-muted" strokeWidth="8" />
                    <circle
                      cx="50"
                      cy="50"
                      r="40"
                      className="fill-none stroke-primary"
                      strokeWidth="8"
                      strokeLinecap="round"
                      strokeDasharray={2 * Math.PI * 40}
                      strokeDashoffset={2 * Math.PI * 40 * (1 - (progress?.percent ?? 0) / 100)}
                    />
                  </svg>
                  <span className="absolute inset-0 flex items-center justify-center font-display text-xl font-bold">
                    {progress?.percent ?? 0}%
                  </span>
                </div>
                <ul className="space-y-2 text-xs">
                  <li className="flex items-center gap-2">
                    <span className="essentra-stat-icon !h-6 !w-6 !rounded-md">
                      <BookOpen className="h-3.5 w-3.5" />
                    </span>
                    {modules.filter((m) => m.percent === 100).length} módulos concluídos
                  </li>
                  <li className="flex items-center gap-2">
                    <span className="essentra-stat-icon !h-6 !w-6 !rounded-md">
                      <ClipboardCheck className="h-3.5 w-3.5" />
                    </span>
                    {modules.filter((m) => m.percent < 100).length} módulos restantes
                  </li>
                  <li className="flex items-center gap-2">
                    <span className="essentra-stat-icon !h-6 !w-6 !rounded-md">
                      <Flame className="h-3.5 w-3.5" />
                    </span>
                    {dashboard.data?.currentStreakDays ?? 0} dias de jornada
                  </li>
                </ul>
              </div>
            </section>

            {/* Próxima aula ao vivo */}
            <NextLiveClassCard />
          </aside>
        </div>
      </div>
    </AppShell>
  );
}