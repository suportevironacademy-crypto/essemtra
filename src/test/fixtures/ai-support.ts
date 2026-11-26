// Small synthetic PDFs generated from a complete object/xref structure.
// No downloaded course content, credentials or production data.
export function pdfFixture(texts: string[], protectedDocument = false): Uint8Array {
  const objects: string[] = ["", "<< /Type /Catalog /Pages 2 0 R >>", ""];
  const kids: string[] = [];
  for (const text of texts) {
    const page = objects.length,
      content = page + 1;
    kids.push(`${page} 0 R`);
    const escaped = text.replace(/[\\()]/g, (value) => `\\${value}`),
      stream = text ? `BT /F1 12 Tf 40 700 Td (${escaped}) Tj ET` : "";
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> >> /Contents ${content} 0 R >>`,
      `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    );
  }
  objects[2] = `<< /Type /Pages /Count ${texts.length} /Kids [${kids.join(" ")}] >>`;
  const encrypt = protectedDocument ? objects.length : null;
  if (protectedDocument)
    objects.push(
      `<< /Filter /Standard /V 1 /R 2 /Length 40 /P -4 /O <${"00".repeat(32)}> /U <${"01".repeat(32)}> >>`,
    );
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (let index = 1; index < objects.length; index++) {
    offsets.push(pdf.length);
    pdf += `${index} 0 obj\n${objects[index]}\nendobj\n`;
  }
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length}\n0000000000 65535 f \n${offsets
    .slice(1)
    .map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`)
    .join(
      "",
    )}trailer\n<< /Size ${objects.length} /Root 1 0 R ${encrypt ? `/Encrypt ${encrypt} 0 R /ID [<${"02".repeat(16)}> <${"02".repeat(16)}>]` : ""} >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(pdf);
}
