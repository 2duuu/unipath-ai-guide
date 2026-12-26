/** The order of the sections, the design and the colour. Contract: "Order and design" in docs/decisions/0029-cv-for-high-school-students.md */
import { useEffect, useRef } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { CvPaper } from '@/components/training/CvPaper';
import { useCopy, type Language } from '@/i18n';
import { ACCENTS, movedSection, type CvView } from '@/lib/cv';
import { writePart } from '@/lib/training';
import { COLORS, DESIGNS, type CvSection, type Layout } from '@/services/training';

const MOVES = [{ step: -1, name: 'up', Icon: ArrowUp }, { step: 1, name: 'down', Icon: ArrowDown }] as const;

export function CvLook({ view, language, layout }: { view: CvView; language: Language; layout: Layout }) {
  const { training: { cv: t } } = useCopy();
  const ref = useRef<HTMLOListElement>(null);
  const focusNext = useRef<{ section: CvSection; name: string } | null>(null);
  const written = view.sections.map(({ id }) => id);
  const change = (part: Partial<Layout>) => writePart('layout', { ...layout, ...part });

  // A row that moves loses the focus, and at an end its button goes away.
  useEffect(() => {
    if (!focusNext.current) return;
    const { section, name } = focusNext.current;
    focusNext.current = null;
    const row = ref.current?.querySelector(`[data-section="${section}"]`);
    (row?.querySelector<HTMLElement>(`[data-move="${name}"]`) ?? row?.querySelector('button'))?.focus();
  });

  return (
    <div className="training-look">
      {written.length > 1 && (
        <section aria-labelledby="cv-order">
          <h3 id="cv-order">{t.order}</h3>
          <p className="applications-small">{t.orderHint}</p>
          <ol ref={ref} className="training-order">
            {written.map((section, index) => (
              <li key={section} data-section={section}>
                <span>{t.steps[section]}</span>
                {MOVES.map(({ step, name, Icon }) => written[index + step] && (
                  <button
                    key={name}
                    type="button"
                    data-move={name}
                    aria-label={t[name](t.steps[section])}
                    onClick={() => {
                      focusNext.current = { section, name };
                      change({ order: movedSection(layout.order, written, section, step) });
                    }}
                  >
                    <Icon aria-hidden="true" />
                  </button>
                ))}
              </li>
            ))}
          </ol>
        </section>
      )}
      <fieldset>
        <legend>{t.design}</legend>
        <div className="training-designs">
          {DESIGNS.map((design) => (
            <div key={design} className="training-design">
              <div aria-hidden="true" className="training-mini"><CvPaper view={view} language={language} layout={{ ...layout, design }} /></div>
              <label>
                <input type="radio" name="cv-design" checked={layout.design === design} onChange={() => change({ design })} />
                <span>{t.designs[design]}</span>
              </label>
            </div>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>{t.color}</legend>
        <div className="training-colors">
          {COLORS.map((color) => (
            <label key={color}>
              <input type="radio" name="cv-color" checked={layout.color === color} onChange={() => change({ color })} />
              <span className="training-swatch" style={{ background: ACCENTS[color] }} aria-hidden="true" />
              <span>{t.colors[color]}</span>
            </label>
          ))}
        </div>
      </fieldset>
    </div>
  );
}
