import { Award } from "lucide-react";
import vyronLogo from "@/assets/vyron-logo.png.asset.json";

export type CertificateData = {
  studentName: string;
  courseTitle: string;
  workloadHours: number;
  performancePercent: number;
  issuedAt: string; // ISO date
  validationCode: string;
  mentorName: string;
};

/**
 * Shared ESSENTRA certificate document — used by the student certificate
 * page (thumbnail + full preview) and any future public validation page.
 * All data comes from props; no fictional placeholder content.
 */
export function Certificate({
  certificate,
  className = "",
}: {
  certificate: CertificateData;
  className?: string;
}) {
  return (
    <div
      className={`certificate-paper ${className}`}
      role="img"
      aria-label={`Certificado de ${certificate.studentName}: ${certificate.courseTitle}, desempenho ${certificate.performancePercent}%`}
    >
      <div className="certificate-document">
        <header className="certificate-top">
          <img src={vyronLogo.url} alt="ESSENTRA" width={1672} height={941} />
          <span>ESCOLA DE RECONSTRUÇÃO EMOCIONAL</span>
        </header>
        <div className="certificate-body">
          <p className="certificate-eyebrow">ESSENTRA</p>
          <h2>CERTIFICADO</h2>
          <p className="certificate-subtitle">DE CONCLUSÃO</p>
          <p className="certificate-intro">Certificamos que</p>
          <h3>{certificate.studentName}</h3>
          <p className="certificate-description">concluiu com dedicação o curso</p>
          <p className="certificate-course">{certificate.courseTitle}</p>
          <p className="certificate-description">
            com carga horária de <strong>{certificate.workloadHours} horas</strong> e desempenho de{" "}
            <strong>{certificate.performancePercent}%</strong>.
          </p>
        </div>
        <footer className="certificate-footer">
          <div className="certificate-signature">
            <strong>{certificate.mentorName}</strong>
            <span>Mentor responsável</span>
          </div>
          <div className="certificate-seal">
            <Award aria-hidden="true" />
            <span>CONCLUSÃO</span>
          </div>
          <div className="certificate-signature">
            <strong>ESSENTRA</strong>
            <span>Coordenação pedagógica</span>
          </div>
        </footer>
        <div className="certificate-record">
          <span>
            Emitido em{" "}
            {new Date(certificate.issuedAt).toLocaleDateString("pt-BR")}
          </span>
          <span>Validação: {certificate.validationCode}</span>
        </div>
      </div>
    </div>
  );
}
