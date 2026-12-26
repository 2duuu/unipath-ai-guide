/** The CV as a PDF, made in the browser. Contract: "Preview and PDF" in docs/decisions/0028-cv-and-letter-training.md, and 0029 */
import type jsPDF from 'jspdf';
import type { Language } from '@/i18n';
import { createDocument, INK, lineHeight, MARGIN, MUTED, PAGE, TRACK, WIDTH, Writer, type TextStyle } from '@/lib/comparison/pdfWriter';
import { ACCENTS, printable, type CvLine, type CvView } from '@/lib/cv';
import type { Layout } from '@/services/training';

/** Font sizes in points, spaces in mm. */
const NORMAL = { name: 22, contact: 10, title: 13, entry: 11, aside: 9.5, text: 10, section: 4, below: 3, between: 2.2 };
const SMALL: typeof NORMAL = { name: 17, contact: 9, title: 11, entry: 10, aside: 8.5, text: 9, section: 2, below: 2, between: 1.1 };
/** The widest time that still fits beside a title, in mm. */
const MAX_ASIDE = 60;

type Line = Omit<CvLine, 'entry'>;

function drawLine(out: Writer, { title, aside, place, details }: Line, size: typeof NORMAL) {
  const titleStyle = { size: size.entry, bold: true };
  const asideStyle = { size: size.aside, color: MUTED };
  out.ensure(lineHeight(size.entry) + (place || details ? lineHeight(size.text) : 0));
  out.lines(aside, asideStyle); // sets the font that measures it
  const width = out.pdf.getTextWidth(aside);
  const isBeside = aside && title && width <= MAX_ASIDE;
  if (isBeside) {
    const { y } = out;
    const page = out.pdf.getNumberOfPages();
    out.text(title, { ...titleStyle, width: WIDTH - width - 6 });
    if (out.pdf.getNumberOfPages() === page) {
      const below = out.y;
      out.y = y + (lineHeight(size.entry) - lineHeight(size.aside)) / 2;
      out.text(aside, { ...asideStyle, x: MARGIN + WIDTH - width, width: width + 1 });
      out.y = below;
    } else out.text(aside, asideStyle);
  } else {
    if (title) out.text(title, titleStyle);
    if (aside) out.text(aside, asideStyle);
  }
  if (place) out.text(place, { size: size.text, color: MUTED });
  if (details) out.text(details, { size: size.text });
  out.space(size.between);
}

function centered(out: Writer, value: string, style: TextStyle) {
  for (const line of out.lines(value, style)) out.text(line, { ...style, x: (PAGE.width - out.pdf.getTextWidth(line)) / 2 });
}

function draw(view: CvView, language: Language, { design, color }: Layout): jsPDF {
  const pdf = createDocument('CV');
  pdf.setLanguage(language === 'ro' ? 'ro' : 'en-GB');
  const out = new Writer(pdf);
  const size = design === 'compact' ? SMALL : NORMAL;
  const isClassic = design === 'classic';
  const write = (value: string, style: TextStyle) => (isClassic ? centered(out, value, style) : out.text(value, style));
  const rule = (y: number, ink: string, width: number) => {
    pdf.setDrawColor(ink);
    pdf.setLineWidth(width);
    pdf.line(MARGIN, y, MARGIN + WIDTH, y);
  };
  const name = printable(view.name);
  const contact = printable(view.contact);
  if (name) write(name, { size: size.name, bold: true });
  if (contact) write(contact, { size: size.contact, color: MUTED });
  for (const { title, lines } of view.sections) {
    out.space(size.section);
    out.ensure(26); // a title never stands alone at the end of a page
    if (isClassic) {
      rule(out.y, ACCENTS[color], 0.25);
      out.space(0.8);
    }
    write(title, { size: size.title, bold: true, color: isClassic ? INK : ACCENTS[color] });
    rule(out.y + 0.6, isClassic ? ACCENTS[color] : TRACK, isClassic ? 0.25 : 0.4);
    out.space(size.below);
    for (const line of lines) {
      drawLine(out, {
        title: printable(line.title), aside: printable(line.aside), place: printable(line.place), details: printable(line.details),
      }, size);
    }
  }
  return pdf;
}

export const createCvPdf = (view: CvView, language: Language, layout: Layout): Blob => draw(view, language, layout).output('blob');
export const countPages = (view: CvView, language: Language, layout: Layout): number => draw(view, language, layout).getNumberOfPages();
