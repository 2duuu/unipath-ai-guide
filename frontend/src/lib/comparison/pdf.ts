/** The chosen programs as a PDF, in the current interface language. */
import { getCopy } from '@/i18n';
import type { ComparisonExport, ComparisonProgram } from '@/types/quiz';
import { drawOverview } from './pdfOverview';
import { ACCENT, createDocument, FONT, INK, lineHeight, MARGIN, MUTED, PAGE, TRACK, WIDTH, Writer } from './pdfWriter';
import {
  byUniversity, componentName, componentScore, FACTS, factText, isKnown, noteText, pointTexts, statusText,
} from './text';

export async function createPdfBlob(data: ComparisonExport): Promise<Blob> {
  const copy = getCopy();
  const c = copy.comparison;
  const programs = byUniversity(data.programs);
  const pdf = createDocument(`UniHub - ${c.pdf.title}`);
  const out = new Writer(pdf);
  const index = (program: ComparisonProgram) => String(Math.round(program.match_score));

  drawOverview(out, data);

  for (const program of programs) {
    out.newPage();
    out.text(program.program_name, { size: 17, bold: true });
    out.text(program.university_name, { size: 11, color: MUTED });
    out.space(3);
    out.text(`${c.scoreLabel}: ${index(program)}`, { size: 13, bold: true, color: ACCENT });
    out.text(`${c.rankLabel}: ${c.rank(program.rank, data.total)}. ${c.notAdmission}`, { size: 9.5 });

    out.heading(c.breakdown);
    for (const component of program.components) {
      const note = noteText(copy, component);
      out.ensure(lineHeight(9.5) * 2 + 4);
      const isMiddle = component.status !== 'scored';
      out.row(componentName(copy, component), componentScore(copy, component), 60, { bold: !isMiddle, color: isMiddle ? MUTED : INK });
      // The bar repeats the number next to the name.
      const x = MARGIN + 90;
      const width = WIDTH - 90;
      const y = out.y - lineHeight(9.5) + 0.3;
      pdf.setFillColor(TRACK);
      pdf.rect(x, y, width, 2.6, 'F');
      const share = component.status === 'not_scored' ? 0 : component.points / component.max_points;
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

    for (const [title, points] of [[c.strengths, program.strengths], [c.weaknesses, program.weaknesses]] as const) {
      out.heading(title);
      const texts = pointTexts(copy, points);
      if (!texts.length) out.text(c.none);
      for (const value of texts) out.text(`• ${value}`);
    }

    out.heading(c.factsTitle);
    for (const key of FACTS) {
      const fact = program.facts[key];
      const value = factText(copy, key, fact);
      out.row(c.facts[key], isKnown(fact) ? `${value} (${statusText(copy, fact)})` : value, 80, isKnown(fact) ? {} : { color: MUTED });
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
