/** The letter and its history as PDFs, made in the browser. Contract: "Preview and PDF" in docs/decisions/0033-motivation-letter.md */
import type { Copy, Language } from '@/i18n';
import { ACCENT, createDocument, MUTED, Writer } from '@/lib/comparison/pdfWriter';
import { printable } from '@/lib/cv';
import type { LetterView } from '@/lib/letter';
import { segmentsOf } from '@/lib/letterHistory';
import type { HistoryRow } from '@/services/training';

const TEXT = 11;

/** `copy` is the dictionary of the letter's language. */
export function createLetterPdf(view: LetterView, language: Language, copy: Copy): Blob {
  const pdf = createDocument(copy.training.cards.motivation_letter.title);
  pdf.setLanguage(language === 'ro' ? 'ro' : 'en-GB');
  const out = new Writer(pdf);
  if (view.name) out.text(printable(view.name), { size: 18, bold: true });
  if (view.contact) out.text(printable(view.contact), { color: MUTED });
  if (view.name || view.contact) out.space(6);
  if (view.about) {
    out.text(printable(view.about), { size: TEXT, bold: true });
    out.space(5);
  }
  for (const text of [view.greeting, ...view.sections.map((section) => section.text)].filter(Boolean)) {
    out.text(printable(text), { size: TEXT });
    out.space(3.5);
  }
  if (view.closing) {
    out.ensure(16); // together with the name
    out.space(2);
    out.text(printable(view.closing), { size: TEXT });
    if (view.signature) out.text(printable(view.signature), { size: TEXT });
  }
  return pdf.output('blob');
}

/** Newest first, as on the page. */
export function createHistoryPdf(rows: HistoryRow[], letter: string, copy: Copy): Blob {
  const { history: t, steps } = copy.training.letter;
  const pdf = createDocument(t.title);
  const out = new Writer(pdf);
  out.text(t.title, { size: 18, bold: true });
  out.text(printable(letter), { color: MUTED });
  for (const row of [...rows].reverse()) {
    out.heading(steps[row.section]);
    const kind = row.kind === 'copied' ? t.kinds.copied(row.copied_from ?? '') : t.kinds[row.kind];
    out.text(printable(`${kind}, ${copy.format.dateTime(row.updated_at)}`), { size: 9.5, bold: true });
    for (const { question, answer } of row.answers.filter((each) => each.answer.trim())) {
      out.space(1);
      out.text(printable(question), { size: 9, color: MUTED });
      out.text(printable(answer), { size: 9.5 });
    }
    out.space(1.5);
    if (!row.text.trim()) out.text(t.blank, { color: MUTED });
    for (const { text, isFromAi } of segmentsOf(row, rows)) {
      if (!text.trim()) continue;
      if (isFromAi) out.text(printable(`${t.fromAi}: ${text}`), { color: ACCENT });
      else out.text(printable(text.trim()));
    }
  }
  return pdf.output('blob');
}
