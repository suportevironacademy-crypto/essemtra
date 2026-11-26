import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, Eye, Lock } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { AppShell, Page } from "@/components/vyron/AppShell";
import { PageHead, btnPrimary, btnOutline, Bar } from "@/components/vyron/ui";
import { Certificate, type CertificateData } from "@/components/vyron/Certificate";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { meta } from "@/components/vyron/meta";
import { useAccount } from "@/components/vyron/AuthProvider";
import { useAcademyCatalog } from "@/hooks/useAcademyCatalog";

export const Route = createFileRoute("/_authenticated/certificados")({
  head: () =>
    meta(
      "Meus certificados",
      "Certificados de conclusão ESSENTRA com curso, desempenho e código de validação.",
    ),
  component: Certificados,
});

function downloadCertificate(certificate: CertificateData) {
  // Print-to-PDF: opens the certificate in a dedicated window sized as the
  // paper document and triggers the browser print dialog (save as PDF).
  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<title>Certificado ESSENTRA — ${certificate.studentName}</title>
<style>body{margin:0;background:#1a1a1a;display:grid;place-items:center;min-height:100vh;padding:24px}
.paper{width:1000px;max-width:96vw}</style></head>
<body><div class="paper" id="cert"></div>
<script>
window.addEventListener("load", () => window.print());
window.onafterprint = () => window.close();
<\/script></body></html>`;
  const win = window.open("", "_blank", "width=1100,height=800");
  if (!win) {
    toast.error("Permita pop-ups para baixar o certificado.");
    return;
  }
  // Render the same document markup inside the new window for fidelity.
  win.document.write(html.replace('<div class="paper" id="cert"></div>', '<div class="paper" id="cert">CARREGANDO…</div>'));
  win.document.close();
  // The styled certificate needs the app CSS; simplest robust path is print of
  // the inline summary card. We render a clean printable version inline.
  win.document.body.innerHTML = `
    <style>
      @page { size: A4 landscape; margin: 0; }
      body { margin: 0; background: #fff; font-family: Georgia, "Times New Roman", serif; color: #222; }
      .sheet { padding: 60px 70px; border-top: 14px solid #C81019; }
      .sheet h1 { font-size: 34px; margin: 8px 0 2px; }
      .eyebrow { color: #C81019; font-weight: 700; letter-spacing: 3px; font-size: 12px; }
      .name { font-size: 30px; margin: 22px 0 4px; }
      .small { color: #666; font-size: 14px; line-height: 1.7; }
      .course { color: #C81019; font-size: 22px; font-weight: 700; margin: 8px 0; }
      .row { display: flex; justify-content: space-between; margin-top: 56px; font-size: 13px; color: #444; }
      .sig { border-top: 1px solid #999; padding-top: 6px; width: 220px; text-align: center; }
      .record { display: flex; justify-content: space-between; margin-top: 40px; font-size: 11px; color: #777; }
    </style>
    <div class="sheet">
      <p class="eyebrow">ESSENTRA — ESCOLA DE RECONSTRUÇÃO EMOCIONAL</p>
      <h1>CERTIFICADO DE CONCLUSÃO</h1>
      <p class="small">Certificamos que</p>
      <p class="name">${escapeHtml(certificate.studentName)}</p>
      <p class="small">concluiu com dedicação o curso</p>
      <p class="course">${escapeHtml(certificate.courseTitle)}</p>
      <p class="small">com carga horária de <strong>${certificate.workloadHours} horas</strong> e desempenho de <strong>${certificate.performancePercent}%</strong>.</p>
      <div class="row">
        <div class="sig"><strong>${escapeHtml(certificate.mentorName)}</strong><br>Mentor responsável</div>
        <div class="sig"><strong>ESSENTRA</strong><br>Coordenação pedagógica</div>
      </div>
      <div class="record">
        <span>Emitido em ${new Date(certificate.issuedAt).toLocaleDateString("pt-BR")}</span>
        <span>Validação: ${certificate.validationCode}</span>
      </div>
    </div>`;
  setTimeout(() => win.print(), 300);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function Certificados() {
  const { account } = useAccount();
  const catalog = useAcademyCatalog({ limit: 20 });
  const [view, setView] = useState<CertificateData | null>(null);

  // Courses fully completed by this student (all published lessons done).
  const completedCourses = (catalog.data?.courses ?? []).filter((course) => {
    const lessons = catalog.data!.lessons.filter(
      (l) => l.courseId === course.id && l.status === "published",
    );
    if (!lessons.length) return false;
    return lessons.every((lesson) =>
      catalog.data!.progress.some(
        (row) =>
          row.userId === account?.id &&
          row.lessonId === lesson.id &&
          row.version === lesson.version &&
          !!row.completedAt,
      ),
    );
  });

  const certificates: CertificateData[] = completedCourses.map((course) => {
    const lessons = catalog.data!.lessons.filter(
      (l) => l.courseId === course.id && l.status === "published",
    );
    // Deterministic validation code derived from student+course ids.
    const seed = `${account?.id ?? ""}:${course.id}`;
    let hash = 0;
    for (let i = 0; i < seed.length; i++) {
      hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
    }
    return {
      studentName: account?.profile.display_name ?? "Aluna Essentra",
      courseTitle: course.title,
      workloadHours: Math.max(1, Math.round((lessons.length * 40) / 60)), // ~40min/lesson
      performancePercent: 100,
      issuedAt: new Date().toISOString(),
      validationCode: `ESS-${hash.toString(36).toUpperCase().padStart(6, "0").slice(0, 6)}`,
      mentorName: "Murilo Uckerman",
    };
  });

  const hasCourses = (catalog.data?.courses ?? []).length > 0;

  return (
    <AppShell role="aluno">
      <Page>
        <PageHead
          title="Meus certificados"
          sub="Certificados liberados automaticamente ao concluir 100% das aulas de um curso."
        />
        {!catalog.loading && !hasCourses && (
          <div className="rounded-lg border border-dashed border-border bg-card p-8 text-center text-sm text-muted-foreground">
            Nenhum curso disponível para a sua conta ainda.
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {certificates.map((certificate) => (
            <article
              key={certificate.validationCode}
              className="rounded-lg border border-border bg-card p-4"
            >
              <Certificate certificate={certificate} className="mb-4 w-full" />
              <div className="text-sm">
                <p className="font-display font-bold">{certificate.courseTitle}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Aluna: {certificate.studentName}
                </p>
                <p className="text-xs text-muted-foreground">
                  Desempenho: {certificate.performancePercent}%
                </p>
                <p className="text-xs text-muted-foreground">
                  Validação: {certificate.validationCode}
                </p>
              </div>
              <div className="mt-4 grid gap-2 min-[400px]:grid-cols-2">
                <Button
                  variant="ghost"
                  onClick={() => setView(certificate)}
                  className={`flex-1 ${btnOutline}`}
                >
                  <Eye className="h-4 w-4" /> Ver certificado
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => downloadCertificate(certificate)}
                  className={`flex-1 ${btnPrimary}`}
                >
                  <Download className="h-4 w-4" /> Baixar
                </Button>
              </div>
            </article>
          ))}
          {/* Pending certificate preview: shows the most in-progress course */}
          {(() => {
            const pending = (catalog.data?.courses ?? []).find((course) => {
              const lessons = catalog.data?.lessons.filter(
                (l) => l.courseId === course.id && l.status === "published",
              );
              if (!lessons?.length) return false;
              const done = lessons.filter((lesson) =>
                catalog.data?.progress.some(
                  (row) =>
                    row.userId === account?.id &&
                    row.lessonId === lesson.id &&
                    row.version === lesson.version &&
                    !!row.completedAt,
                ),
              ).length;
              return done > 0 && done < lessons.length;
            });
            if (!pending || !catalog.data) return null;
            const progressRows = catalog.data.progress;
            const lessons = catalog.data.lessons.filter(
              (l) => l.courseId === pending.id && l.status === "published",
            );
            const done = lessons.filter((lesson) =>
              progressRows.some(
                (row) =>
                  row.userId === account?.id &&
                  row.lessonId === lesson.id &&
                  row.version === lesson.version &&
                  !!row.completedAt,
              ),
            ).length;
            const percent = Math.round((done * 100) / lessons.length);
            return (
              <article className="rounded-lg border border-dashed border-border bg-card p-4">
                <p className="flex items-center gap-2 font-display font-bold">
                  <Lock className="h-4 w-4 text-muted-foreground" /> {pending.title}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Libera ao concluir todas as aulas do curso.
                </p>
                <div className="mt-4 flex items-center gap-2">
                  <Bar v={percent} />
                  <span className="text-xs">{percent}%</span>
                </div>
              </article>
            );
          })()}
        </div>
      </Page>
      <Dialog
        open={Boolean(view)}
        onOpenChange={(open) => {
          if (!open) setView(null);
        }}
      >
        <DialogContent className="max-h-[90dvh] w-[calc(100%-24px)] max-w-4xl overflow-y-auto rounded-lg border-border bg-card p-3 pt-12 sm:p-6 sm:pt-12">
          <DialogTitle className="sr-only">Certificado de conclusão</DialogTitle>
          <DialogDescription className="sr-only">
            Certificado de {view?.studentName} — {view?.courseTitle}
          </DialogDescription>
          {view && <Certificate certificate={view} />}
        </DialogContent>
      </Dialog>
    </AppShell>
  );
}
