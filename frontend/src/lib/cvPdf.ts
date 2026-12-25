/** The CV as a PDF, made in the browser. Contract: "Preview and PDF" in docs/decisions/0028-cv-and-letter-training.md */
import type { Language } from '@/i18n';
import { ACCENT, createDocument, lineHeight, MARGIN, MUTED, TRACK, WIDTH, Writer } from '@/lib/comparison/pdfWriter';
import { printable, type CvLine, type CvView } from '@/lib/cv';

const TITLE = { size: 11, bold: true };
const ASIDE = { size: 9.5, color: MUTED };
/** The widest time that still fits beside a title, in mm. */
const MAX_ASIDE = 60;

function drawLine(out: Writer, { title, aside, place, details }: CvLine) {
  out.ensure(lineHeight(11) + (place || details ? lineHeight(10) : 0));
  out.lines(aside, ASIDE); // sets the font that measures it
  const width = out.pdf.getTextWidth(aside);
  const isBeside = aside && title && width <= MAX_ASIDE;
  if (isBeside) {
    const { y } = out;
    const page = out.pdf.getNumberOfPages();
    out.text(title, { ...TITLE, width: WIDTH - width - 6 });
    if (out.pdf.getNumberOfPages() === page) {
      const below = out.y;
      out.y = y + (lineHeight(11) - lineHeight(9.5)) / 2;
      out.text(aside, { ...ASIDE, x: MARGIN + WIDTH - width, width: width + 1 });
      out.y = below;
    } else out.text(aside, ASIDE);
  } else {
    if (title) out.text(title, TITLE);
    if (aside) out.text(aside, ASIDE);
  }
  if (place) out.text(place, { size: 10, color: MUTED });
  if (details) out.text(details, { size: 10 });
  out.space(2.2);
}

export function createCvPdf(view: CvView, language: Language): Blob {
  const pdf = createDocument('CV');
  pdf.setLanguage(language === 'ro' ? 'ro' : 'en-GB');
  const out = new Writer(pdf);
  const name = printable(view.name);
  const contact = printable(view.contact);
  if (name) out.text(name, { size: 22, bold: true });
  if (contact) out.text(contact, { size: 10, color: MUTED });
  for (const { title, lines } of view.sections) {
    out.space(4);
    out.ensure(26); // a title never stands alone at the end of a page
    out.text(title, { size: 13, bold: true, color: ACCENT });
    pdf.setDrawColor(TRACK);
    pdf.setLineWidth(0.4);
    pdf.line(MARGIN, out.y + 0.6, MARGIN + WIDTH, out.y + 0.6);
    out.space(3);
    for (const line of lines) {
      drawLine(out, {
        title: printable(line.title), aside: printable(line.aside), place: printable(line.place), details: printable(line.details),
      });
    }
  }
  return pdf.output('blob');
}
