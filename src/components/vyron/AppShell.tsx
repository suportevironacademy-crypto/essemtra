import { Link, useLocation, useNavigate, type LinkProps } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  listNotificationsFn,
  markNotificationReadFn,
  getAppearanceFn,
} from "@/lib/essentra.functions";
import {
  Home,
  BookOpen,
  Video,
  ClipboardCheck,
  TrendingUp,
  Award,
  MessageSquare,
  Settings,
  Search,
  ChevronDown,
  CalendarDays,
  DoorOpen,
  Users,
  FolderOpen,
  PlayCircle,
  BarChart3,
  FileText,
  GraduationCap,
  Languages,
  Layers,
  CreditCard,
  Wallet,
  FileSignature,
  CalendarPlus,
  User,
  LogOut,
  Menu,
  Bot,
  Bell,
  Brain,
  CalendarCheck,
  Image,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetTitle,
  SheetDescription,
  SheetTrigger,
} from "@/components/ui/sheet";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import bannerIndicar from "@/assets/indicar-banner.jpg";
import { useAccount } from "./AuthProvider";
import { supabase } from "@/integrations/supabase/client";
import { useQueryClient } from "@tanstack/react-query";
import { AiNotificationBell } from "./ai/AiActivityCenter";

export type Role = "aluno" | "professor" | "admin";
type Item = { label: string; to: NonNullable<LinkProps["to"]>; icon: typeof Home; badge?: number };

const menus: Record<Role, Item[]> = {
  aluno: [
    { label: "Início", to: "/inicio", icon: Home },
    { label: "Meus Cursos", to: "/cursos", icon: BookOpen },
    { label: "Minha Jornada", to: "/minha-jornada", icon: TrendingUp },
    { label: "Diário Emocional", to: "/diario", icon: BookOpen },
    { label: "EVA — Assistente IA", to: "/eva", icon: Bot },
    { label: "Aulas ao Vivo", to: "/aulas-ao-vivo", icon: Video },
    { label: "Comunidade", to: "/comunidade", icon: Users },
    { label: "Materiais e E-books", to: "/materiais", icon: FolderOpen },
    { label: "Certificados", to: "/certificados", icon: Award },
    { label: "Suporte", to: "/suporte", icon: MessageSquare },
  ],
  professor: [
    { label: "Dashboard", to: "/professor", icon: Home },
    { label: "Minha agenda", to: "/professor/agenda", icon: CalendarDays },
    { label: "Minhas salas", to: "/professor/salas", icon: DoorOpen },
    { label: "Videoaulas gravadas", to: "/professor/aulas", icon: PlayCircle },
    { label: "Aulas ao vivo", to: "/professor/aulas-ao-vivo", icon: Video },
    { label: "Meus alunos", to: "/professor/alunos", icon: Users },
    { label: "Cursos", to: "/professor/cursos", icon: BookOpen },
    { label: "Materiais", to: "/professor/materiais", icon: FolderOpen },
    { label: "Acervo anterior", to: "/acervo", icon: FolderOpen },
    { label: "Avaliações e Exercícios", to: "/professor/avaliacoes", icon: Bot },
    { label: "Desempenho", to: "/professor/desempenho", icon: TrendingUp },
    { label: "Relatórios", to: "/professor/relatorios", icon: BarChart3 },
    { label: "Busca por significado", to: "/professor/busca", icon: Search },
    { label: "Assistente", to: "/assistente", icon: Bot },
    { label: "Meus atendimentos", to: "/atendimentos", icon: MessageSquare },
    { label: "Atividades e notificações", to: "/atividade", icon: ClipboardCheck },
    { label: "Configurações", to: "/professor/configuracoes", icon: Settings },
  ],
  admin: [
    { label: "Dashboard", to: "/admin", icon: Home },
    { label: "Alunos", to: "/admin/alunos", icon: GraduationCap },
    { label: "Professores", to: "/admin/professores", icon: Users },
    { label: "Cursos", to: "/admin/cursos", icon: BookOpen },
    { label: "Acervo anterior", to: "/acervo", icon: FolderOpen },
    { label: "Idiomas", to: "/admin/idiomas", icon: Languages },
    { label: "Níveis", to: "/admin/niveis", icon: Layers },
    { label: "Salas", to: "/admin/salas", icon: DoorOpen },
    { label: "Planos", to: "/admin/planos", icon: Wallet },
    { label: "Pagamentos", to: "/admin/pagamentos", icon: CreditCard },
    { label: "Contratos", to: "/admin/contratos", icon: FileSignature },
    { label: "Certificados", to: "/admin/certificados", icon: Award },
    { label: "Avaliações", to: "/admin/avaliacoes", icon: ClipboardCheck },
    { label: "Relatórios", to: "/admin/relatorios", icon: FileText },
    { label: "Configurações", to: "/admin/configuracoes", icon: Settings },
    { label: "Configuração da IA", to: "/admin/ia", icon: Bot },
    { label: "Configuração da EVA", to: "/admin/ia", icon: Brain },
    { label: "Jornada e planejamento", to: "/admin/jornada", icon: CalendarCheck },
    { label: "Comunidade", to: "/admin/comunidade", icon: Users },
    { label: "Aparência", to: "/admin/aparencia", icon: Image },
    { label: "Busca por significado", to: "/admin/busca", icon: Search },
    { label: "Assistente", to: "/assistente", icon: Bot },
    { label: "Atendimentos", to: "/admin/atendimentos", icon: MessageSquare },
    { label: "Atividades e notificações", to: "/atividade", icon: ClipboardCheck },
  ],
};

const who: Record<Role, { role: string }> = {
  aluno: { role: "Aluno" },
  professor: { role: "Professor" },
  admin: { role: "Administrador" },
};

export function Logo({ className = "w-full" }: { className?: string }) {
  // Wordmark ESSENTRA desenhado em SVG+tipografia — sem assets externos.
  return (
    <span
      aria-label="ESSENTRA — Escola de Reconstrução Emocional"
      className={`inline-flex items-center gap-2.5 ${className}`}
    >
      <EssentraMarkSvg className="h-8 w-8 shrink-0 text-primary" />
      <span className="flex min-w-0 flex-col leading-none">
        <span className="font-display text-[15px] font-bold tracking-[0.22em] text-foreground">
          ESSENTRA
        </span>
        <span className="mt-0.5 hidden text-[7.5px] font-semibold uppercase tracking-[0.24em] text-muted-foreground sm:block">
          Reconstrução Emocional
        </span>
      </span>
    </span>
  );
}

/** Símbolo da marca (pétala/lotus) — mesma arte do login, em SVG inline. */
export function EssentraMarkSvg({ className = "h-8 w-8" }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden="true" fill="none">
      <path
        d="M24 6c3.6 5.4 5.4 10.2 5.4 14.4 0 3.4-1 6.5-2.9 9.2L24 33l-2.5-3.4c-1.9-2.7-2.9-5.8-2.9-9.2C18.6 16.2 20.4 11.4 24 6Z"
        fill="currentColor"
        opacity="0.95"
      />
      <path
        d="M10 20c5.5 1 9.8 3.4 12.7 7.2 1.7 2.3 2.8 5 3.2 8l.5 4.2-4.2-.9c-3-.7-5.6-2.2-7.7-4.5C11.4 30.7 10.2 26 10 20Z"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      <path
        d="M38 20c-5.5 1-9.8 3.4-12.7 7.2-1.7 2.3-2.8 5-3.2 8l-.5 4.2 4.2-.9c3-.7 5.6-2.2 7.7-4.5 2.3-3.3 3.5-8 3.5-14Z"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function isActive(path: string, to: string, role: Role) {
  const root = `/${role}`;
  if (to === root) return path === root || path === `${root}/`;
  return path === to || path.startsWith(to + "/");
}

export function AppShell({ role, children }: { role: Role; children: ReactNode }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { account } = useAccount();
  const notifications = useQuery({
    queryKey: ["essentra-notifications", account?.id],
    enabled: !!account,
    queryFn: () => listNotificationsFn({ data: { unreadOnly: false } }),
  });
  const appearance = useQuery({
    queryKey: ["essentra-appearance"],
    enabled: !!account && role === "aluno",
    queryFn: () => getAppearanceFn({ data: {} }),
  });
  const [open, setOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchText, setSearchText] = useState("");
  const searchRoute =
    role === "admin" ? "/admin/busca" : role === "professor" ? "/professor/busca" : "/busca";
  const items = menus[role];
  const displayName = account?.profile.display_name || who[role].role;
  const u = {
    name: `Olá, ${displayName.split(" ")[0]}`,
    role: who[role].role,
    i: displayName.slice(0, 1).toUpperCase(),
  };
  async function signOut() {
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    await navigate({ to: "/auth", replace: true });
  }
  const nav = (
    <nav aria-label="Menu principal" className="space-y-1">
      {items.map(({ label, to, icon: Icon, badge }) => {
        const active =
          isActive(pathname, to, role) ||
          (role === "aluno" && to === "/cursos" && pathname.startsWith("/aula/")) ||
          (role === "professor" &&
            to === "/professor/avaliacoes" &&
            pathname === "/professor/avaliacoes-ia");
        return (
          <Link
            key={to}
            to={to}
            onClick={() => setMenuOpen(false)}
            aria-current={active ? "page" : undefined}
            className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors ${active ? "bg-primary text-primary-foreground shadow-glow" : "text-sidebar-foreground hover:bg-sidebar-accent"}`}
          >
            <Icon className="h-[18px] w-[18px]" strokeWidth={1.6} />
            <span className="flex-1 text-left">{label}</span>
            {badge && (
              <span
                className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-semibold ${active ? "bg-primary-foreground text-primary" : "bg-primary text-primary-foreground"}`}
              >
                {badge}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );

  const sidebarFooter = (
    <div className="pt-3">
      {role === "aluno" && (
        <div className="relative overflow-hidden rounded-xl border border-sidebar-border">
          {/* Lion card — brief item 4. Falls back to the built-in photo until
              the admin uploads the cinematic lion image in /admin/aparencia. */}
          <img
            src={appearance.data?.ok && appearance.data.data.lionCardUrl
              ? appearance.data.data.lionCardUrl
              : bannerIndicar}
            alt="Leão em luz vermelha — força e reconstrução"
            loading="lazy"
            width={512}
            height={640}
            className="h-64 w-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-background via-background/40 to-transparent" />
          <div className="absolute inset-x-0 bottom-0 p-3">
            <p className="text-[13px] leading-snug text-primary-foreground">
              <span className="mb-1 block font-display text-xl leading-none text-primary">“</span>
              Aqui você aprende, se reconstrói e volta a cuidar de quem realmente importa:{" "}
              <strong className="text-primary">VOCÊ</strong>.
            </p>
          </div>
        </div>
      )}
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button
            variant="outline"
            className="logout-cta mt-8 w-full border-primary/40 bg-transparent text-primary hover:bg-primary hover:text-primary-foreground hover:shadow-glow"
          >
            <LogOut className="h-4 w-4" strokeWidth={1.8} />
            Sair da conta
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Sair da conta?</AlertDialogTitle>
            <AlertDialogDescription>
              Você será desconectado da sua conta ESSENTRA. Deseja continuar?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => void signOut()}>Sair</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );

  return (
    <div className="academy-layout flex min-h-screen w-full bg-background text-foreground">
      <aside className="academy-sidebar sticky top-0 hidden h-screen shrink-0 flex-col overflow-y-auto border-r border-sidebar-border bg-sidebar p-3 lg:flex">
        <div className="sidebar-logo mb-3 px-2 pt-1">
          <Link to="/">
            <Logo />
          </Link>
        </div>
        {nav}
        {sidebarFooter}
      </aside>

      <div className="academy-workspace min-w-0 flex-1">
        <header className="academy-header sticky top-0 z-20 flex items-center gap-4 border-b border-border bg-background/90 px-6 py-3 backdrop-blur">
          <div className="min-w-0 lg:hidden">
            <Link to="/" aria-label="ESSENTRA — Início">
              <Logo className="w-28" />
            </Link>
          </div>
          <form
            className="relative hidden max-w-xl flex-1 sm:block"
            onSubmit={(event) => {
              event.preventDefault();
              if (searchText.trim())
                void navigate({ to: searchRoute, search: { q: searchText.trim() } });
            }}
          >
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              aria-label="Busca no conteúdo oficial"
              placeholder="Descreva sua dúvida sobre aulas e materiais…"
              value={searchText}
              maxLength={2000}
              onChange={(event) => setSearchText(event.target.value)}
              className="w-full rounded-lg border border-input bg-card py-2.5 pl-10 pr-4 text-sm placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
            />
          </form>
          <div className="ml-auto flex items-center gap-5">
            {/* Notifications bell */}
            <div className="relative">
              <Button
                variant="ghost"
                aria-label="Notificações"
                aria-expanded={notificationsOpen}
                onClick={() => setNotificationsOpen((o) => !o)}
                className="h-11 w-11 p-0"
              >
                <Bell className="h-5 w-5" />
                {notifications.data?.ok &&
                  notifications.data.data.some((n) => !n.readAt) && (
                    <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-primary" />
                  )}
              </Button>
              {notificationsOpen && (
                <div className="absolute right-0 top-12 z-20 w-80 rounded-xl border border-border bg-card p-2 text-sm shadow-xl">
                  <div className="mb-1 flex items-center justify-between px-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Notificações
                    <Link to="/notificacoes" className="font-normal normal-case text-primary hover:underline">
                      Ver todas
                    </Link>
                  </div>
                  {notifications.data?.ok && notifications.data.data.length ? (
                    notifications.data.data.slice(0, 8).map((n) => (
                      <button
                        key={n.id}
                        onClick={async () => {
                          if (!n.readAt) await markNotificationReadFn({ data: { id: n.id } });
                          setNotificationsOpen(false);
                          if (n.link) void navigate({ to: n.link as never });
                        }}
                        className={`mb-1 block w-full rounded-lg px-3 py-2 text-left transition hover:bg-secondary ${
                          n.readAt ? "opacity-60" : "font-medium"
                        }`}
                      >
                        <div className="text-sm text-white">{n.title}</div>
                        {n.body && (
                          <div className="line-clamp-2 text-xs text-muted-foreground">{n.body}</div>
                        )}
                      </button>
                    ))
                  ) : (
                    <div className="px-3 py-4 text-xs text-muted-foreground">Nenhuma notificação recente.</div>
                  )}
                </div>
              )}
            </div>

            <AiNotificationBell />
            <div className="relative">
              <Button
                variant="ghost"
                aria-label="Minha conta"
                aria-expanded={open}
                onClick={() => setOpen((o) => !o)}
                className="h-11 gap-2.5 px-1"
              >
                <div className="flex h-9 w-9 items-center justify-center rounded-full bg-secondary font-semibold">
                  {u.i}
                </div>
                <div className="hidden text-left leading-tight sm:block">
                  <div className="text-sm font-semibold">{u.name}</div>
                  <div className="text-xs text-muted-foreground">{u.role}</div>
                </div>
                <ChevronDown className="h-4 w-4 text-muted-foreground" />
              </Button>
              {open && (
                <div className="absolute right-0 top-12 w-52 rounded-lg border border-border bg-card p-1.5 text-sm">
                  <Link
                    to="/inicio"
                    onClick={() => setOpen(false)}
                    className="block rounded-md px-3 py-2 hover:bg-secondary"
                  >
                    Área do aluno
                  </Link>
                  {account?.roles.some((r) => r === "professor" || r === "admin") && (
                    <Link
                      to="/professor"
                      onClick={() => setOpen(false)}
                      className="block rounded-md px-3 py-2 hover:bg-secondary"
                    >
                      Área do professor
                    </Link>
                  )}
                  {account?.roles.includes("admin") && (
                    <Link
                      to="/admin"
                      onClick={() => setOpen(false)}
                      className="block rounded-md px-3 py-2 hover:bg-secondary"
                    >
                      Painel administrativo
                    </Link>
                  )}
                  <Button
                    variant="ghost"
                    className="w-full justify-start text-primary"
                    onClick={() => void signOut()}
                  >
                    <LogOut />
                    Sair da conta
                  </Button>
                </div>
              )}
            </div>
          </div>
        </header>
        {children}
      </div>
      <nav
        aria-label="Navegação rápida"
        className="academy-bottom-nav fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-border bg-background/95 backdrop-blur lg:hidden"
      >
        {items.slice(0, 4).map(({ label, to, icon: Icon }) => {
          const active =
            isActive(pathname, to, role) ||
            (role === "aluno" && to === "/cursos" && pathname.startsWith("/aula/"));
          const shortLabel =
            label === "Dashboard"
              ? "Início"
              : label
                  .replace(/^(Meus |Minhas |Minha )/, "")
                  .replace("Aulas ao vivo", "Ao vivo")
                  .replace("Agendar aula", "Agendar");
          return (
            <Link
              key={to}
              to={to}
              aria-current={active ? "page" : undefined}
              className={`flex min-w-0 flex-col items-center justify-center gap-1 py-2 text-[10px] font-semibold ${active ? "text-primary" : "text-muted-foreground"}`}
            >
              <Icon className="h-5 w-5 shrink-0" />
              <span className="truncate max-w-full">{shortLabel}</span>
            </Link>
          );
        })}
        <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
          <SheetTrigger asChild>
            <Button
              variant="ghost"
              className="h-auto flex-col gap-1 rounded-none py-2 text-[10px] text-muted-foreground"
              aria-label="Abrir menu"
            >
              <Menu className="h-5 w-5" />
              Menu
            </Button>
          </SheetTrigger>
          <SheetContent
            side="left"
            className="academy-mobile-menu w-[min(86vw,360px)] overflow-y-auto bg-sidebar px-4 pb-8 pt-5"
          >
            <SheetTitle className="sr-only">Menu ESSENTRA — {u.role}</SheetTitle>
            <SheetDescription className="sr-only">Todas as páginas da sua área.</SheetDescription>
            <Logo className="mb-4 w-36" />
            <p className="mb-4 border-b border-border pb-4 text-sm font-semibold">
              {u.name} <span className="ml-2 text-xs text-muted-foreground">{u.role}</span>
            </p>
            {nav}
            {sidebarFooter}
          </SheetContent>
        </Sheet>
      </nav>
    </div>
  );
}

export function Page({ children }: { children: ReactNode }) {
  return <div className="academy-page min-w-0 space-y-4 p-4 lg:p-6">{children}</div>;
}
