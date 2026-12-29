/** The fact sheet and the draft as PDFs, made in the browser. Contract: "Preview and PDF" in docs/decisions/0034-recommendation-letter.md */
import type { Copy, Language } from '@/i18n';
import { ACCENT, createDocument, INK, MARGIN, MUTED, Writer } from '@/lib/comparison/pdfWriter';
import { printable } from '@/lib/cv';
import type { DraftView, SheetView } from '@/lib/recommendation';

const TEXT = 11;
/** In mm: the room to sign, and the line. */
const SIGNATURE = { height: 16, width: 65 };

function start(title: string, language: Language) {
  const pdf = createDocument(title);
  pdf.setLanguage(language === 'ro' ? 'ro' : 'en-GB');
  return { pdf, out: new Writer(pdf) };
}

export function createSheetPdf(view: SheetView, language: Language): Blob {
  const { pdf, out } = start(view.title, language);
  out.text(view.title, { size: 16, bold: true, color: ACCENT });
  out.space(3);
  if (view.name) out.text(printable(view.name), { size: 13, bold: true });
  if (view.email) out.text(printable(view.email), { color: MUTED });
  if (view.rows.length) out.space(3);
  for (const { title, text } of view.rows) out.row(title, printable(text), 55);
  for (const { title, text } of view.texts) {
    out.heading(title);
    out.text(printable(text), { size: TEXT });
  }
  return pdf.output('blob');
}

/** `copy` is the dictionary of the letter's language. Nothing is on the line for the signature. */
export function createDraftPdf(view: DraftView, language: Language, copy: Copy): Blob {
  const { pdf, out } = start(copy.training.cards.recommendation_letter.title, language);
  out.text(printable(view.title), { size: 16, bold: true });
  out.text(printable(view.about), { color: MUTED });
  out.space(6);
  view.paragraphs.forEach((text, index) => {
    // The last one stays together with the signature, unless it is long.
    if (index === view.paragraphs.length - 1) out.ensure(SIGNATURE.height + 24);
    out.text(printable(text), { size: TEXT });
    out.space(3.5);
  });
  out.ensure(SIGNATURE.height + 6 * view.signedBy.length + 2);
  out.space(SIGNATURE.height);
  pdf.setDrawColor(INK);
  pdf.setLineWidth(0.25);
  pdf.line(MARGIN, out.y, MARGIN + SIGNATURE.width, out.y);
  out.space(1.5);
  for (const text of view.signedBy) out.text(printable(text), { size: TEXT });
  return pdf.output('blob');
}
