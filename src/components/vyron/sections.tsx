import type { ReactNode } from "react";
import { toast } from "sonner";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AppShell, Page, type Role } from "@/components/vyron/AppShell";
import {
  Bar,
  PageHead,
  Panel,
  Stat,
  Table,
  Tag,
  Avatar,
  MiniChart,
  Field,
  btnPrimary,
  btnOutline,
} from "@/components/vyron/ui";
import { useDemo, type StudentRow } from "@/components/vyron/store";

type Section = {
  title: string;
  sub: string;
  action?: string;
  stats?: [string, string][];
  head?: string[];
  rows?: ReactNode[][];
  rowsFn?: (students: StudentRow[]) => ReactNode[][];
  extra?: ReactNode;
};

const status = (s: string) => (
  <Tag
    tone={
      s === "Ativo" || s === "Pago" || s === "Assinado" || s === "Válido" || s === "Aprovada"
        ? "ok"
        : s === "Ao vivo"
          ? "live"
          : s === "Pendente" || s === "Em revisão"
            ? "warn"
            : "muted"
    }
  >
    {s}
  </Tag>
);
const acts = (...a: string[]) => (
  <div className="flex gap-1">
    {a.map((x) => (
      <button
        key={x}
        onClick={() => toast.success(`${x}: ação registrada`)}
        className="rounded-md border border-border px-2 py-1 text-xs hover:bg-secondary"
      >
        {x}
      </button>
    ))}
  </div>
);
const person = (n: string) => (
  <span className="flex items-center gap-2">
    <Avatar name={n} className="h-7 w-7" />
    {n}
  </span>
);
const teachers = ["Carlos Mendes", "Ana Costa", "Lucas Oliveira", "Juliana Lima", "Ricardo Alves"];

export const sections = {
  // professor
  "professor/agenda": {
    title: "Minha agenda",
    sub: "Suas aulas da semana.",
    head: ["Dia", "Horário", "Turma", "Alunos", "Status"],
    rows: [
      ["Hoje", "18:00", "Inglês — Nível 2", "12/20", status("Ao vivo")],
      ["Hoje", "20:00", "Inglês — Nível 1", "15/20", status("Agendada")],
      ["Amanhã", "19:00", "Inglês — Nível 3", "9/20", status("Agendada")],
      ["Sexta", "18:00", "Inglês — Nível 2", "14/20", status("Agendada")],
    ],
  },
  "professor/cursos": {
    title: "Cursos",
    sub: "Cursos em que você leciona.",
    head: ["Curso", "Módulos", "Aulas", "Alunos"],
    rows: [
      ["Inglês — Nível 1", "4", "22", "48"],
      ["Inglês — Nível 2", "4", "24", "61"],
      ["Inglês — Nível 3", "5", "28", "32"],
    ],
  },
  "professor/materiais": {
    title: "Materiais",
    sub: "Apostilas, slides e arquivos das aulas.",
    action: "Enviar material",
    head: ["Arquivo", "Curso", "Tipo", "Atualizado", ""],
    rows: [
      ["Present Perfect.pdf", "Inglês — Nível 2", "Apostila", "10/10/2026", acts("Editar")],
      ["Conversação — Slides.pptx", "Inglês — Nível 2", "Slides", "08/10/2026", acts("Editar")],
      ["Vocabulário Viagens.pdf", "Inglês — Nível 1", "Apostila", "02/10/2026", acts("Editar")],
    ],
  },
  "professor/aulas": {
    title: "Aulas",
    sub: "Aulas gravadas publicadas.",
    action: "Nova aula",
    head: ["Aula", "Curso", "Duração", "Visualizações", ""],
    rows: [
      ["Present Perfect — Aula 12", "Inglês — Nível 2", "44 min", "212", acts("Editar")],
      ["Past Continuous", "Inglês — Nível 2", "32 min", "305", acts("Editar")],
      ["Revisão do Nível 1", "Inglês — Nível 2", "30 min", "341", acts("Editar")],
    ],
  },
  "professor/desempenho": {
    title: "Desempenho",
    sub: "Médias das suas turmas por competência.",
    stats: [
      ["Média das turmas", "7,8"],
      ["Frequência média", "87%"],
      ["Aprovação", "91%"],
      ["Alunos em reforço", "9"],
    ],
    extra: (
      <Panel title="Evolução média das turmas">
        <MiniChart data={[52, 55, 58, 61, 63, 66, 68, 70, 72, 74]} />
      </Panel>
    ),
  },
  "professor/relatorios": {
    title: "Relatórios",
    sub: "Relatórios de turmas e alunos.",
    head: ["Relatório", "Período", ""],
    rows: [
      ["Frequência por turma", "Outubro/2026", acts("Baixar")],
      ["Notas das avaliações", "Outubro/2026", acts("Baixar")],
      ["Alunos com dificuldade", "Últimos 30 dias", acts("Baixar")],
    ],
  },
  // admin
  "admin/alunos": {
    title: "Alunos",
    sub: "Gerencie os alunos da plataforma.",
    action: "Novo aluno",
    head: ["Aluno", "Curso", "Nível", "Progresso", "Plano", "Status", ""],
    rowsFn: (students) =>
      students.map((s, i) => [
        person(s.name),
        s.course,
        s.level,
        <span className="flex w-28 items-center gap-2">
          <Bar v={s.pct} />
          {s.pct}%
        </span>,
        ["Evolução", "Profissional", "Essencial"][i % 3],
        status(i === 5 ? "Pendente" : "Ativo"),
        acts("Editar"),
      ]),
  },
  "admin/professores": {
    title: "Professores",
    sub: "Gerencie os professores.",
    action: "Novo professor",
    head: ["Professor", "Idiomas", "Turmas", "Alunos", "Status", ""],
    rows: teachers.map((t, i) => [
      person(t),
      ["Inglês", "Inglês, Espanhol", "Inglês", "Alemão", "Japonês"][i],
      String(3 + (i % 3)),
      String(40 + i * 11),
      status(i === 4 ? "Ao vivo" : "Ativo"),
      acts("Editar"),
    ]),
  },
  "admin/cursos": {
    title: "Cursos",
    sub: "Cursos e módulos.",
    action: "Novo curso",
    head: ["Curso", "Idioma", "Níveis", "Alunos", ""],
    rows: [
      ["Inglês completo", "Inglês", "3", "412", acts("Editar")],
      ["Alemão completo", "Alemão", "3", "128", acts("Editar")],
      ["Japonês completo", "Japonês", "3", "96", acts("Editar")],
      ["Espanhol completo", "Espanhol", "3", "203", acts("Editar")],
    ],
  },
  "admin/idiomas": {
    title: "Idiomas",
    sub: "Idiomas oferecidos.",
    action: "Novo idioma",
    head: ["Idioma", "Cursos", "Professores", "Status", ""],
    rows: [
      ["Inglês", "1", "8", status("Ativo"), acts("Editar")],
      ["Alemão", "1", "3", status("Ativo"), acts("Editar")],
      ["Japonês", "1", "2", status("Ativo"), acts("Editar")],
      ["Espanhol", "1", "4", status("Ativo"), acts("Editar")],
    ],
  },
  "admin/salas": {
    title: "Salas",
    sub: "Salas ao vivo (máximo 20 alunos).",
    action: "Nova sala",
    head: ["Sala", "Professor", "Horário", "Alunos", "Status", ""],
    rows: [
      ["Inglês — Nível 2", "Carlos Mendes", "18:00", "12/20", status("Ao vivo"), acts("Editar")],
      ["Inglês — Nível 2", "Ana Costa", "20:00", "12/20", status("Agendada"), acts("Editar")],
      ["Alemão — Nível 1", "Juliana Lima", "19:00", "8/20", status("Agendada"), acts("Editar")],
      ["Inglês — Nível 1", "Lucas Oliveira", "17:00", "18/20", status("Finalizada"), acts("Ver")],
    ],
  },
  "admin/pagamentos": {
    title: "Pagamentos",
    sub: "PIX, cartão e boleto.",
    stats: [
      ["Recebido no mês", "R$ 184.320"],
      ["Pendentes", "R$ 12.480"],
      ["PIX", "58%"],
      ["Cartão / Boleto", "34% / 8%"],
    ],
    head: ["Aluno", "Plano", "Método", "Valor", "Vencimento", "Status"],
    rowsFn: (students) =>
      students.map((s, i) => [
        person(s.name),
        ["Evolução", "Profissional", "Essencial"][i % 3],
        ["PIX", "Cartão", "Boleto"][i % 3],
        ["R$ 289", "R$ 449", "R$ 189"][i % 3],
        `${10 + i}/10/2026`,
        status(i % 4 === 3 ? "Pendente" : "Pago"),
      ]),
  },
  "admin/contratos": {
    title: "Contratos",
    sub: "Registro de aceite e assinatura.",
    head: ["Aluno", "Plano", "Data", "Aceite", "Assinatura", "Pagamento", "Versão"],
    rowsFn: (students) =>
      students.map((s, i) => [
        person(s.name),
        ["Evolução", "Profissional", "Essencial"][i % 3],
        `0${1 + i}/09/2026`,
        "Sim — IP registrado",
        status(i === 5 ? "Pendente" : "Assinado"),
        status(i % 4 === 3 ? "Pendente" : "Pago"),
        "v2.1",
      ]),
  },
  "admin/certificados": {
    title: "Certificados",
    sub: "Criar, editar, validar e cancelar certificados.",
    action: "Novo certificado",
    head: ["Aluno", "Curso / Nível", "Professor", "Data", "Carga", "Código", "Status", ""],
    rows: [
      [
        person("João Silva"),
        "Inglês — Nível 1",
        "Carlos Mendes",
        "28/03/2025",
        "60h",
        "VYR-ING1-7F3K2",
        status("Válido"),
        acts("Ver", "Editar", "Cancelar"),
      ],
      [
        person("Maria Souza"),
        "Inglês — Nível 2",
        "Ana Costa",
        "02/09/2026",
        "60h",
        "VYR-ING2-K81PZ",
        status("Válido"),
        acts("Ver", "Editar", "Cancelar"),
      ],
      [
        person("Pedro Santos"),
        "Espanhol — Básico",
        "Ana Costa",
        "—",
        "40h",
        "VYR-ESP0-4MN2Q",
        status("Em revisão"),
        acts("Validar"),
      ],
    ],
  },
  "admin/avaliacoes": {
    title: "Avaliações",
    sub: "Todas as avaliações da plataforma.",
    head: ["Avaliação", "Curso", "Respostas", "Média", "Status"],
    rows: [
      ["Prova de Gramática", "Inglês — Nível 2", "58", "7,9", status("Aprovada")],
      ["Listening — Unidade 4", "Inglês — Nível 2", "41", "7,4", status("Em revisão")],
      ["Vocabulário — Viagens", "Alemão — Nível 1", "22", "8,1", status("Aprovada")],
    ],
  },
  "admin/relatorios": {
    title: "Relatórios",
    sub: "Relatórios gerenciais.",
    head: ["Relatório", "Período", ""],
    rows: [
      ["Faturamento", "Outubro/2026", acts("Baixar")],
      ["Matrículas e cancelamentos", "Últimos 12 meses", acts("Baixar")],
      ["Desempenho por idioma", "Outubro/2026", acts("Baixar")],
      ["Uso das salas", "Outubro/2026", acts("Baixar")],
    ],
  },
} satisfies Record<string, Section>;

export function SectionPage({ role, id }: { role: Role; id: keyof typeof sections }) {
  const s: Section = sections[id];
  const { students } = useDemo();
  return (
    <AppShell role={role}>
      <Page>
        <PageHead title={s.title} sub={s.sub}>
          {s.action && (
            <Button
              variant="ghost"
              onClick={() => toast.success(`${s.action}: formulário aberto`)}
              className={btnPrimary}
            >
              <Plus className="h-4 w-4" />
              {s.action}
            </Button>
          )}
        </PageHead>
        {s.stats && (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {s.stats.map(([l, v]) => (
              <Stat key={l} label={l} value={v} />
            ))}
          </div>
        )}
        {s.extra}
        {s.head && (s.rowsFn || s.rows) && (
          <Table head={s.head} rows={(s.rowsFn ? s.rowsFn(students) : s.rows)!} />
        )}
      </Page>
    </AppShell>
  );
}

export function LevelRules() {
  const levels = [
    ["Nível 1", "0", "30"],
    ["Nível 2", "31", "60"],
    ["Nível 3", "61", "85"],
    ["Conclusão", "86", "100"],
  ];
  return (
    <Panel title="Regra de nível (por desempenho)">
      <div className="space-y-3">
        {levels.map(([n, a, b]) => (
          <div key={n} className="grid grid-cols-[120px_1fr_1fr] items-end gap-3">
            <span className="pb-2 text-sm font-semibold">{n}</span>
            <Field label="De (%)" value={a} type="number" />
            <Field label="Até (%)" value={b} type="number" />
          </div>
        ))}
      </div>
      <Button
        variant="ghost"
        onClick={() => toast.success("Faixas de nível atualizadas")}
        className={`mt-4 ${btnPrimary}`}
      >
        Salvar faixas
      </Button>
      <Button variant="ghost" className={`ml-2 mt-4 ${btnOutline}`}>
        Restaurar padrão
      </Button>
    </Panel>
  );
}
