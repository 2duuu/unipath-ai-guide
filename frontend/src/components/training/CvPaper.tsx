/** The CV on its sheet. Contract: "The CV beside the form" and "Order and design" in docs/decisions/0029-cv-for-high-school-students.md */
import { Pencil } from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';
import { dictionaries, useCopy, type Language } from '@/i18n';
import { ACCENTS, COUNTED_SECTIONS, keyOf, type CvLine, type CvView } from '@/lib/cv';
import type { CvSection, CvText, Layout } from '@/services/training';

const Bars = ({ widths }: { widths: number[] }) => (
  <>{widths.map((width, index) => <span key={index} className="training-paper-bar" style={{ width: `${width}%` }} />)}</>
);

export function CvPaper({ view, language, layout, changed, onEdit }: {
  view: CvView;
  /** Of the titles. */
  language: Language;
  layout: Layout;
  /** The key of what was changed last. */
  changed?: string | null;
  /** While the student writes. Shows outlines of what can still come. */
  onEdit?: (section: CvText, entry: number) => void;
}) {
  const { training: { cv: t } } = useCopy();
  const titles = dictionaries[language].training.cv.steps;

  const block = (section: CvText, entry: number, name: string, children: ReactNode) => {
    const key = keyOf(section, entry);
    return (
      <div key={key} data-key={key} className={`training-paper-line${changed === key ? ' changed' : ''}`}>
        {children}
        {onEdit && (
          <button type="button" className="training-paper-edit" aria-label={t.edit(name)} onClick={() => onEdit(section, entry)}>
            <Pencil aria-hidden="true" />
          </button>
        )}
      </div>
    );
  };
  const line = (section: CvSection, { entry, title, aside, place, details }: CvLine) => block(section, entry, title || t.entry(entry + 1), (
    <>
      <p className="training-paper-first">{title && <strong>{title}</strong>} {aside && <span className="training-paper-aside">{aside}</span>}</p>
      {place && <p className="training-paper-aside">{place}</p>}
      {details && <p className="training-paper-details">{details}</p>}
    </>
  ));

  return (
    <div className={`training-paper ${layout.design}`} style={{ '--accent': ACCENTS[layout.color] } as CSSProperties}>
      {view.name || view.contact ? block('contact', 0, t.steps.contact, (
        <div className="training-paper-head">
          {view.name && <p className="training-paper-name">{view.name}</p>}
          {view.contact && <p className="training-paper-aside">{view.contact}</p>}
        </div>
      )) : onEdit && <div aria-hidden="true" className="training-paper-head still-empty"><Bars widths={[45, 65]} /></div>}
      {(onEdit ? layout.order : view.sections.map(({ id }) => id)).map((id) => {
        const section = view.sections.find((each) => each.id === id);
        if (section) {
          return (
            <section key={id}>
              <h3 lang={language}>{section.title}</h3>
              {section.lines.map((each) => line(id, each))}
            </section>
          );
        }
        return COUNTED_SECTIONS.includes(id) && (
          <div key={id} aria-hidden="true" className="training-paper-outline">
            <p className="training-paper-title">{titles[id]}</p>
            <Bars widths={[55, 80]} />
          </div>
        );
      })}
    </div>
  );
}
