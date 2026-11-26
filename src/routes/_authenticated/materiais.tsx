import { createFileRoute, Link } from "@tanstack/react-router";
import { meta } from "@/components/vyron/meta";
import { BookOpen, FileText, Headphones, Download } from "lucide-react";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/_authenticated/materiais")({
  head: () => meta("Materiais e E-books", "Biblioteca digital da ESSENTRA."),
  component: MateriaisPage,
});

function MateriaisPage() {
  return (
    <div className="mx-auto max-w-5xl space-y-8 p-6">
      <header>
        <h1 className="font-display text-3xl font-bold text-white">Materiais e E-books</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          E-books, PDFs, áudios e guias de reflexão para aprofundar sua jornada.
        </p>
      </header>

      <div className="grid gap-4 md:grid-cols-2">
        {[
          {
            icon: BookOpen,
            title: "Materiais das aulas",
            body: "Cada aula do curso possui materiais complementares no próprio player.",
            action: { label: "Ver módulos do curso", to: "/cursos" },
          },
          {
            icon: FileText,
            title: "Exercícios práticos",
            body: "Atividades de reflexão e autoavaliação disponíveis na área de avaliações.",
            action: { label: "Abrir exercícios", to: "/avaliacoes" },
          },
          {
            icon: Headphones,
            title: "Áudios de direcionamento",
            body: "Serão publicados pela equipe conforme o planejamento dos 30 dias.",
            action: { label: "Ver minha jornada", to: "/minha-jornada" },
          },
          {
            icon: Download,
            title: "Downloads autorizados",
            body: "Arquivos liberados para download aparecem junto de cada aula concluída.",
            action: { label: "Continuar assistindo", to: "/cursos" },
          },
        ].map(({ icon: Icon, title, body, action }) => (
          <div key={title} className="flex flex-col rounded-xl border border-border bg-card p-5">
            <Icon className="h-5 w-5 text-primary" />
            <p className="mt-3 text-sm font-semibold text-white">{title}</p>
            <p className="mt-1 flex-1 text-xs text-muted-foreground">{body}</p>
            <Button asChild variant="outline" size="sm" className="mt-4 w-fit">
              <Link to={action.to}>{action.label}</Link>
            </Button>
          </div>
        ))}
      </div>
    </div>
  );
}
