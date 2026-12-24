/** @file Build a PDF with a known fact for Server and browser upload checks. */

const projectCode = 'Project code: Willow-47.';
const offsetDigits = 10;

/** Build one uncompressed page so tests can read the supplied text without a PDF dependency. */
function pageObjects(text: string)
{
  const stream = `BT /F1 18 Tf 20 80 Td (${text}) Tj ET`;
  const page = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 350 120] ' +
    '/Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>';
  return [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    page,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
  ];
}

/** Return the same document for upload and byte comparison. Supply plain ASCII text. */
export function uploadPdf(text = projectCode)
{
  const objects = pageObjects(text);
  const offsets: number[] = [];
  let pdf = '%PDF-1.4\n';
  for (const [index, object] of objects.entries()) {
    offsets.push(pdf.length);
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }

  const tableOffset = pdf.length;
  // PDF reserves the first entry for the free object numbered zero.
  const entries = objects.length + 1;
  pdf += `xref\n0 ${entries}\n0000000000 65535 f \n`;
  for (const offset of offsets) {
    const number = String(offset);
    const paddedOffset = number.padStart(offsetDigits, '0');
    pdf += `${paddedOffset} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${entries} /Root 1 0 R >>\nstartxref\n${tableOffset}\n%%EOF\n`;
  return Buffer.from(pdf);
}
