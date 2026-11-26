import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowUpRight,
  Award,
  BookOpen,
  CalendarDays,
  ChartNoAxesColumnIncreasing,
  CheckCircle2,
  ChevronRight,
  Clock3,
  CreditCard,
  Crown,
  Diamond,
  FileText,
  Globe2,
  Headphones,
  MinusCircle,
  Play,
  RefreshCw,
  Settings,
  ShieldCheck,
  Star,
  Users,
  Video,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { AppShell, Page } from "../AppShell";
import { useAccount } from "../AuthProvider";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { getStudentSubscriptionFn } from "@/lib/academy/subscription.functions";
import { FormError } from "./forms";

function useSubscription() {
  const { account } = useAccount();
  return useQuery({
    queryKey: ["student-subscription", account?.id],
    enabled: !!account,
    retry: false,
    queryFn: async () => {
      const result = await getStudentSubscriptionFn();
      if (!result.ok) throw new Error(result.message);
      return result.data;
    },
  });
}
const date = (value: string | null) =>
  value
    ? new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo" }).format(new Date(value))
    : "Não informada";
function IconBadge({
  icon: Icon,
  tone = "red",
}: {
  icon: LucideIcon;
  tone?: "red" | "green" | "amber" | "neutral";
}) {
  return (
    <span className={`subscription-icon subscription-icon--${tone}`}>
      <Icon size={21} strokeWidth={1.7} aria-hidden="true" />
    </span>
  );
}
function PanelHeading({
  icon: Icon,
  title,
  children,
  tone,
}: {
  icon: LucideIcon;
  title: string;
  children?: React.ReactNode;
  tone?: "green" | "amber";
}) {
  return (
    <div className="subscription-panel-heading">
      <IconBadge icon={Icon} tone={tone ?? "red"} />
      <div>
        <h2>{title}</h2>
        {children ? <p>{children}</p> : null}
      </div>
    </div>
  );
}
function PlanArtwork() {
  return (
    <svg className="subscription-art" viewBox="0 0 350 240" fill="none" aria-hidden="true">
      <defs>
        <linearGradient
          id="subscription-red"
          x1="280"
          y1="30"
          x2="125"
          y2="220"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="#ff1b26" />
          <stop offset=".46" stopColor="#720512" />
          <stop offset="1" stopColor="#110409" />
        </linearGradient>
      </defs>
      <path
        d="M42 -20 198 110 267 23 350 -16 236 152 211 241 157 241 185 145Z"
        fill="url(#subscription-red)"
        stroke="#a71220"
      />
      <path
        d="m12 0 155 150-24 90M319 -12 212 134 186 240M350 31 254 166 234 240"
        stroke="#ff2435"
        strokeOpacity=".46"
      />
      <path d="m254 53 15-30 26-12-28 37-10 41-14 2Z" fill="#ff2637" />
      <circle cx="268" cy="37" r="9" fill="#ff2734" opacity=".6" />
    </svg>
  );
}
const resources: {
  icon: LucideIcon;
  title: string;
  description: string;
  to: "/aulas-ao-vivo" | "/cursos" | "/avaliacoes" | "/certificados" | "/progresso";
}[] = [
  {
    icon: Video,
    title: "Aulas ao vivo",
    description: "Encontre os encontros da sua turma.",
    to: "/aulas-ao-vivo",
  },
  {
    icon: Play,
    title: "Aulas gravadas",
    description: "Continue de onde parou, no seu ritmo.",
    to: "/cursos",
  },
  {
    icon: Globe2,
    title: "Seus idiomas",
    description: "Explore os cursos da sua matrícula.",
    to: "/cursos",
  },
  {
    icon: FileText,
    title: "Exercícios e avaliações",
    description: "Pratique e teste seus conhecimentos.",
    to: "/avaliacoes",
  },
  {
    icon: Award,
    title: "Certificados",
    description: "Consulte os certificados emitidos.",
    to: "/certificados",
  },
  {
    icon: ChartNoAxesColumnIncreasing,
    title: "Acompanhamento de desempenho",
    description: "Acompanhe sua evolução.",
    to: "/progresso",
  },
  {
    icon: BookOpen,
    title: "Cursos disponíveis na plataforma",
    description: "Acesse os conteúdos liberados para você.",
    to: "/cursos",
  },
];
export function StudentSubscription() {
  const query = useSubscription();
  const [selectedPlan, setSelectedPlan] = useState("");
  const data = query.data;
  const now = data ? Date.parse(data.serverNow) : 0;
  const active =
    data?.enrollments.filter(
      (row) =>
        row.status === "active" &&
        (!row.startsAt || Date.parse(row.startsAt) <= now) &&
        (!row.endsAt || Date.parse(row.endsAt) > now),
    ) ?? [];
  const availableIds = new Set(
    (active.length ? active : (data?.enrollments ?? [])).map((row) => row.planId),
  );
  const plans = data?.plans.filter((row) => availableIds.has(row.id)) ?? [];
  const legacyPlan = plans.find((row) => row.id === selectedPlan) ?? plans[0];
  const subscription = data?.subscription;
  const officialPlan = data?.catalogPlans?.find((row) => row.id === subscription?.planId);
  const plan = officialPlan
    ? {
        id: officialPlan.id,
        title: officialPlan.title,
        description: officialPlan.description,
        priceCents:
          subscription?.cycle === "annual"
            ? officialPlan.annualPriceCents
            : officialPlan.monthlyPriceCents,
        currency: "BRL",
      }
    : legacyPlan;
  const enrollments = (data?.enrollments ?? []).filter((row) =>
    plan ? row.planId === plan.id : row.planId === null,
  );
  const current = active.filter((row) => (plan ? row.planId === plan.id : row.planId === null));
  const hasAccess = subscription
    ? ["active", "trialing"].includes(subscription.status) &&
      Date.parse(subscription.currentPeriodStart) <= now &&
      Date.parse(subscription.currentPeriodEnd) > now
    : current.length > 0;
  const statusLabel = subscription
    ? hasAccess
      ? subscription.status === "trialing"
        ? "PERÍODO DE TESTE"
        : "ASSINATURA ATIVA"
      : subscription.status === "cancelled"
        ? "ASSINATURA CANCELADA"
        : Date.parse(subscription.currentPeriodStart) > now
          ? "ASSINATURA AGENDADA"
          : "ASSINATURA EXPIRADA"
    : hasAccess
      ? "MATRÍCULA ATIVA"
      : "SEM ASSINATURA ATIVA";
  // Subscription periods and enrollment periods are explicit sources; neither
  // proves an automatic payment or the price charged in a previous contract.
  const bounded = subscription
    ? Date.parse(subscription.currentPeriodEnd)
    : current.length && current.every((row) => row.endsAt)
      ? Math.min(...current.map((row) => Date.parse(row.endsAt!)))
      : null;
  const days = bounded === null ? null : Math.max(0, Math.ceil((bounded - now) / 86400000));
  const starts = subscription
    ? [subscription.currentPeriodStart]
    : enrollments.flatMap((row) => (row.startsAt ? [row.startsAt] : [])).sort();
  const usage = data?.liveUsage;
  const percent = usage ? Math.min(100, Math.round((usage.reserved * 100) / usage.limit)) : 0;
  const benefits = officialPlan?.benefits ?? [];
  const additional = [
    ...new Set(
      (data?.catalogPlans ?? [])
        .filter((row) => row.enabled && row.position > (officialPlan?.position ?? Infinity))
        .flatMap((row) => row.benefits)
        .filter((value) => !benefits.includes(value)),
    ),
  ];
  return (
    <AppShell role="aluno">
      <Page>
        <div className="academy-subscription">
          <Link to="/planos" className="subscription-back">
            <ArrowLeft size={14} /> Voltar para planos
          </Link>
          <header className="subscription-page-heading">
            <div>
              <h1>Minha assinatura</h1>
              <p>
                Gerencie sua assinatura, acompanhe seu uso e aproveite os benefícios da VYRON
                Academy.
              </p>
            </div>
          </header>
          <FormError error={query.error?.message ?? null} />
          {query.isPending ? (
            <p role="status" className="subscription-loading">
              Carregando sua assinatura…
            </p>
          ) : query.isError ? (
            <Button variant="outline" onClick={() => void query.refetch()}>
              Tentar novamente
            </Button>
          ) : (
            <>
              {!subscription && plans.length > 1 ? (
                <label className="subscription-plan-select">
                  Plano{" "}
                  <select
                    value={plan?.id ?? ""}
                    onChange={(event) => setSelectedPlan(event.target.value)}
                  >
                    {plans.map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.title}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              <div className="subscription-grid">
                <section className="subscription-hero" aria-labelledby="subscription-plan-title">
                  <PlanArtwork />
                  <div className={`subscription-status ${hasAccess ? "is-active" : ""}`}>
                    <span />
                    {statusLabel}
                  </div>
                  <h2 id="subscription-plan-title">
                    {plan?.title ??
                      (hasAccess ? "Seu acesso VYRON" : "Seu próximo passo começa aqui")}
                  </h2>
                  <p className="subscription-tagline">
                    {hasAccess
                      ? "Aprenda, pratique e evolua no seu ritmo."
                      : "Conheça os planos e encontre o ideal para você."}
                  </p>
                  <div className="subscription-hero-stats">
                    <div>
                      <IconBadge icon={CalendarDays} />
                      <div>
                        <span>Plano atual</span>
                        <strong>
                          {subscription
                            ? subscription.cycle === "annual"
                              ? "Plano anual"
                              : "Plano mensal"
                            : (plan?.title ?? "Plano não vinculado")}
                        </strong>
                        <small>
                          {plan?.priceCents != null
                            ? `${officialPlan ? "Valor no catálogo: " : ""}${new Intl.NumberFormat(
                                "pt-BR",
                                {
                                  style: "currency",
                                  currency: plan.currency,
                                },
                              ).format(
                                plan.priceCents / 100,
                              )}${officialPlan ? (subscription?.cycle === "annual" ? "/ano" : "/mês") : ""}`
                            : "Valor não informado"}
                        </small>
                      </div>
                    </div>
                    <div>
                      <IconBadge icon={Clock3} />
                      <div>
                        <strong>{days === null ? "Vigência" : `${days} dias restantes`}</strong>
                        <small>
                          {bounded === null
                            ? "Prazo não informado"
                            : `Até ${date(new Date(bounded).toISOString())}`}
                        </small>
                      </div>
                    </div>
                    <div>
                      <IconBadge icon={Star} />
                      <div>
                        <strong>
                          {hasAccess ? "Seu acesso está ativo" : "Acesso não confirmado"}
                        </strong>
                        <small>
                          {hasAccess ? "Aproveite seus conteúdos" : "Consulte a administração"}
                        </small>
                      </div>
                    </div>
                  </div>
                </section>
                <div className="subscription-overview">
                  <section className="subscription-panel subscription-usage">
                    <div className="subscription-usage-title">
                      <PanelHeading icon={Video} title="Uso das aulas ao vivo" />
                      <span>Neste mês</span>
                    </div>
                    <strong>
                      {usage
                        ? `${usage.reserved} de ${usage.limit} aulas ao vivo reservadas`
                        : "Uso mensal não informado"}
                    </strong>
                    {usage ? (
                      <div className="flex items-center gap-3">
                        <div
                          className="subscription-usage-track flex-1"
                          role="progressbar"
                          aria-label="Uso da cota mensal"
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-valuenow={percent}
                        >
                          <span
                            className="block h-full rounded-full bg-primary"
                            style={{ width: `${percent}%` }}
                          />
                        </div>
                        <span className="text-[10px]">{percent}%</span>
                      </div>
                    ) : (
                      <div className="subscription-usage-track" aria-hidden="true" />
                    )}
                    <p>
                      {usage
                        ? hasAccess
                          ? `Você ainda pode reservar ${usage.remaining} aulas ao vivo neste mês.`
                          : "Consulte a administração para renovar seu período de acesso."
                        : "A cota e a presença mensal ainda não foram registradas."}
                    </p>
                  </section>
                  <section className="subscription-panel subscription-renewal">
                    <PanelHeading icon={RefreshCw} title="Informações de renovação" />
                    <span className="subscription-renewal-state">
                      {data?.renewal
                        ? data.renewal.autoRenew
                          ? "Preferência de renovação ativada"
                          : "Renovação automática desativada"
                        : "Renovação não informada"}
                    </span>
                    <dl>
                      <div>
                        <CalendarDays />
                        <dt>{subscription ? "Fim do período:" : "Próxima renovação:"}</dt>
                        <dd>
                          {subscription ? date(subscription.currentPeriodEnd) : "Não informada"}
                        </dd>
                      </div>
                      <div>
                        <CalendarDays />
                        <dt>{subscription ? "Início do período:" : "Início da matrícula:"}</dt>
                        <dd>{date(starts[0] ?? null)}</dd>
                      </div>
                      <div>
                        <CreditCard />
                        <dt>Forma de pagamento:</dt>
                        <dd>Não cadastrada</dd>
                      </div>
                    </dl>
                    <Dialog>
                      <DialogTrigger asChild>
                        <Button variant="outline" className="subscription-manage">
                          <Settings size={15} />
                          Gerenciar assinatura
                        </Button>
                      </DialogTrigger>
                      <DialogContent>
                        <DialogHeader>
                          <DialogTitle>Gerenciar assinatura</DialogTitle>
                          <DialogDescription>
                            Para alterar seu plano, consultar pagamentos ou solicitar o
                            cancelamento, entre em contato com a administração da VYRON Academy.
                          </DialogDescription>
                        </DialogHeader>
                        <div className="flex flex-wrap gap-3">
                          <Button asChild>
                            <Link to="/atendimentos">Meus atendimentos</Link>
                          </Button>
                          <Button asChild variant="outline">
                            <Link to="/planos">Consultar planos</Link>
                          </Button>
                        </div>
                      </DialogContent>
                    </Dialog>
                  </section>
                </div>
                <section className="subscription-panel subscription-benefits">
                  <PanelHeading icon={CheckCircle2} title="O que seu plano inclui" tone="green">
                    {plan?.description ||
                      "Os benefícios específicos ainda não foram informados no seu plano."}
                  </PanelHeading>
                  <p className="subscription-resource-note">
                    Acesse os recursos disponíveis para sua matrícula.
                  </p>
                  <div className="subscription-resources">
                    {benefits.length
                      ? benefits.map((benefit, index) => (
                          <div key={benefit} className="subscription-resource">
                            <IconBadge icon={resources[index % resources.length]!.icon} />
                            <div>
                              <h3>{benefit}</h3>
                              <p>Benefício cadastrado no plano.</p>
                            </div>
                          </div>
                        ))
                      : resources.map(({ icon, title, description, to }) => (
                          <Link key={title} to={to} className="subscription-resource">
                            <IconBadge icon={icon} />
                            <div>
                              <h3>{title}</h3>
                              <p>{description}</p>
                            </div>
                            <ChevronRight className="subscription-resource-arrow" size={15} />
                          </Link>
                        ))}
                  </div>
                </section>
                <section className="subscription-panel subscription-limits">
                  <PanelHeading
                    icon={MinusCircle}
                    title="Limites do plano / não incluído"
                    tone="amber"
                  >
                    Consulte as condições registradas do seu plano.
                  </PanelHeading>
                  {[
                    {
                      icon: Users,
                      title: "Limite de aulas ao vivo",
                      text: usage
                        ? `Cota contratada de ${usage.limit} aulas por mês. O excedente não está incluído.`
                        : "Cota mensal não informada. Consulte a administração.",
                    },
                    {
                      icon: Crown,
                      title: "Recursos adicionais",
                      text: additional.length
                        ? additional.join(" · ")
                        : "Nenhum benefício adicional listado para comparação.",
                    },
                    {
                      icon: Diamond,
                      title: "Benefícios de outros planos",
                      text: "Confira as opções disponíveis para a sua conta.",
                    },
                  ].map(({ icon, title, text }) => (
                    <div className="subscription-limit" key={title}>
                      <IconBadge icon={icon} tone="neutral" />
                      <div>
                        <h3>{title}</h3>
                        <p>{text}</p>
                      </div>
                    </div>
                  ))}
                  <Link to="/planos" className="subscription-view-plans">
                    Conhecer planos <ArrowUpRight size={15} />
                  </Link>
                </section>
              </div>
              <footer className="subscription-help">
                <IconBadge icon={Headphones} />
                <div>
                  <h2>Precisa de ajuda com sua assinatura?</h2>
                  <p>A equipe VYRON está aqui para ajudar você.</p>
                </div>
                <Button asChild variant="outline">
                  <Link to="/atendimentos">
                    Meus atendimentos <ArrowUpRight size={14} />
                  </Link>
                </Button>
                <span>
                  <ShieldCheck size={15} /> Sua conta, sempre protegida
                </span>
              </footer>
            </>
          )}
        </div>
      </Page>
    </AppShell>
  );
}
export function StudentPlans() {
  const query = useSubscription();
  const catalogue = query.data?.catalogPlans?.filter((row) => row.enabled);
  const plans = catalogue?.length
    ? catalogue.map((row) => ({
        id: row.id,
        title: row.title,
        description: row.description,
        priceCents: row.monthlyPriceCents,
        currency: "BRL",
        benefits: row.benefits,
        monthlyLive: row.monthlyLive,
        annualPriceCents: row.annualPriceCents,
      }))
    : (query.data?.plans ?? []).map((row) => ({
        ...row,
        benefits: [] as string[],
        monthlyLive: null,
        annualPriceCents: null,
      }));
  return (
    <AppShell role="aluno">
      <Page>
        <div className="academy-subscription">
          <Link className="subscription-back" to="/minha-assinatura">
            <ArrowLeft size={14} /> Minha assinatura
          </Link>
          <header className="subscription-page-heading">
            <div>
              <h1>Planos VYRON</h1>
              <p>
                Catálogo atual de planos. Consulte sua assinatura para conferir a cota contratada.
              </p>
            </div>
          </header>
          <FormError error={query.error?.message ?? null} />
          {query.isPending ? (
            <p role="status">Carregando planos…</p>
          ) : query.isError ? (
            <Button variant="outline" onClick={() => void query.refetch()}>
              Tentar novamente
            </Button>
          ) : (
            <div className="subscription-plans">
              {plans.map((plan) => (
                <article className="subscription-panel" key={plan.id}>
                  <IconBadge icon={Star} />
                  <h2 className="mt-4 text-2xl font-semibold">{plan.title}</h2>
                  <p className="my-3 whitespace-pre-wrap text-muted-foreground">
                    {plan.description || "Benefícios ainda não informados."}
                  </p>
                  <p className="mb-5 font-semibold">
                    {plan.priceCents === null
                      ? "Consulte o valor com a administração"
                      : new Intl.NumberFormat("pt-BR", {
                          style: "currency",
                          currency: plan.currency,
                        }).format(plan.priceCents / 100) + (plan.monthlyLive ? "/mês" : "")}
                  </p>
                  {plan.monthlyLive ? (
                    <p className="mb-3 text-sm font-semibold">
                      {plan.monthlyLive} aulas ao vivo por mês
                    </p>
                  ) : null}
                  {plan.annualPriceCents !== null ? (
                    <p className="mb-4 text-sm text-muted-foreground">
                      Plano anual:{" "}
                      {new Intl.NumberFormat("pt-BR", {
                        style: "currency",
                        currency: "BRL",
                      }).format(plan.annualPriceCents / 100)}
                    </p>
                  ) : null}
                  {plan.benefits.length ? (
                    <ul className="mb-5 space-y-2 text-sm text-muted-foreground">
                      {plan.benefits.map((value) => (
                        <li key={value} className="flex gap-2">
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-primary" />
                          {value}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  <Button asChild>
                    <Link to="/minha-assinatura">Ver minha assinatura</Link>
                  </Button>
                </article>
              ))}
              {!plans.length ? (
                <section className="subscription-panel">
                  <h2>Nenhum plano vinculado à sua conta</h2>
                  <p className="my-3 text-muted-foreground">
                    Entre em contato com a administração para conhecer os planos e confirmar sua
                    matrícula.
                  </p>
                  <Button asChild variant="outline">
                    <Link to="/atendimentos">Meus atendimentos</Link>
                  </Button>
                </section>
              ) : null}
            </div>
          )}
        </div>
      </Page>
    </AppShell>
  );
}
