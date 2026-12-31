/** The chosen programs as a PDF, in the current interface language. */
import { getCopy } from '@/i18n';
import type { ComparisonExport } from '@/types/quiz';
import { drawOverview } from './pdfOverview';
import { ACCENT, createDocument, FONT, INK, lineHeight, MARGIN, MUTED, PAGE, TRACK, WARNING, WIDTH, Writer } from './pdfWriter';
import { DEADLINES } from './programFacts';
import { byUniversity, factText, isKnown, statusText } from './text';
import { comparisonView } from './view';

export async function createPdfBlob(data: ComparisonExport): Promise<Blob> {
  const copy = getCopy();
  const c = copy.comparison;
  const programs = byUniversity(data.programs);
  const pdf = createDocument(`UniHub - ${c.pdf.title}`);
  const out = new Writer(pdf);
  const view = comparisonView(copy, data);

  drawOverview(out, data, view);

  for (const program of programs) {
    out.newPage();
    out.text(program.program_name, { size: 17, bold: true });
    out.text(program.university_name, { size: 11, color: MUTED });
    if (view.tag(program)) out.text(view.tag(program), { size: 9.5, bold: true, color: WARNING });
    out.space(3);
    out.text(`${c.scoreLabel}: ${view.index(program)}`, { size: 13, bold: true, color: ACCENT });
    out.text(`${c.rankLabel}: ${view.place(program)}. ${c.notAdmission}`, { size: 9.5 });
    if (view.coverage(program)) out.text(view.coverage(program), { size: 9.5 });

    out.heading(c.breakdown);
    const parts = view.parts(program);
    if (!parts.length) out.text(c.none);
    for (const { name, score, status, points, max, note } of parts) {
      out.ensure(lineHeight(9.5) * 2 + 4);
      const isMiddle = status !== 'scored';
      out.row(name, score, 60, { bold: !isMiddle, color: isMiddle ? MUTED : INK });
      // The bar repeats the number next to the name.
      const x = MARGIN + 90;
      const width = WIDTH - 90;
      const y = out.y - lineHeight(9.5) + 0.3;
      pdf.setFillColor(TRACK);
      pdf.rect(x, y, width, 2.6, 'F');
      const share = points === null ? 0 : points / max;
      if (share > 0) {
        const length = width * Math.min(1, share);
        pdf.setFillColor(isMiddle ? '#c9d8ea' : ACCENT);
        pdf.rect(x, y, length, 2.6, 'F');
        // A middle value has stripes, as on the page, so that it does not look like a match.
        pdf.setDrawColor('#7f9cbf');
        pdf.setLineWidth(0.45);
        for (let left = x + 0.4; isMiddle && left + 1.6 < x + length; left += 1.9) pdf.line(left, y + 2.4, left + 1.4, y + 0.2);
      }
      if (note) out.text(note, { size: 8.5, color: MUTED });
      out.space(note ? 1.8 : 0.8);
    }

    // Version 1 has a note at each part instead.
    const care = view.care(program);
    for (const { title, items } of [...view.lists(program), ...(view.isCriteria && care.items.length ? [care] : [])]) {
      out.heading(title);
      if (!items.length) out.text(c.none);
      for (const value of items) out.text(`• ${value}`);
    }

    out.heading(c.factsTitle);
    for (const key of view.facts) {
      const fact = program.facts[key];
      const value = factText(copy, key, fact);
      const status = [statusText(copy, fact), fact?.academic_year].filter(Boolean);
      const source = fact?.source_url ? `\n${c.criteria.source}: ${fact.source_url}` : '';
      out.row(c.facts[key], isKnown(fact) ? `${value} (${status.join(', ')})${source}` : value, 80, isKnown(fact) ? {} : { color: MUTED });
      if (key === DEADLINES && isKnown(fact)) out.row('', c.deadlines.check, 80, { color: MUTED });
    }
    out.row(c.website, program.official_url ?? c.unknown, 80);
  }

  const pages = pdf.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    pdf.setPage(page);
    pdf.setFont(FONT, 'normal');
    pdf.setFontSize(8.5);
    pdf.setTextColor(MUTED);
    pdf.text(c.pdf.page(page, pages), PAGE.width - MARGIN, PAGE.height - 12, { align: 'right' });
  }
  return pdf.output('blob');
}
