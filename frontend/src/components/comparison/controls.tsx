/** Buttons and messages for choosing what to compare, on the quiz results and the universities list. */
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useCopy } from '@/i18n';
import { MAX_COMPARED, useSelection, type Choice, type Selection } from '@/lib/comparison/selection';
import { FULL_COMPARISON_PACKAGE } from '@/lib/packages';
import { ROUTES } from '@/lib/routes';
import './comparison.css';

const buttonId = (selection: Selection, id: number) => `compare-${selection.kind}-${id}`;

const linkId = (selection: Selection) => `compare-link-${selection.kind}`;

/** The button on a card. */
export function CompareButton({ selection, choice }: { selection: Selection; choice: Choice }) {
  const c = useCopy().comparison;
  const isSelected = useSelection(selection).selected.some(({ id }) => id === choice.id);
  const action = isSelected ? c.remove : c.add;
  return (
    <button
      type="button"
      id={buttonId(selection, choice.id)}
      className={`compare-button ${isSelected ? 'selected' : ''}`}
      aria-label={c.named(action, choice.label)}
      onClick={() => (isSelected ? selection.remove(choice.id) : selection.add(choice))}
    >
      {action}
    </button>
  );
}

/** Announces the latest change. */
export function SelectionStatus({ selection }: { selection: Selection }) {
  const copy = useCopy();
  const { status } = useSelection(selection);
  // Screen readers announce text that changes, not text that is there from the start.
  const [announced, setAnnounced] = useState('');
  const message = status?.(copy) ?? '';
  useEffect(() => setAnnounced(message), [message]);
  return <p role="status" className="comparison-status">{announced}</p>;
}

/** Shown when one more than the limit is added. */
export function LimitMessage({ selection }: { selection: Selection }) {
  const c = useCopy().comparison;
  const { selected, waiting, max } = useSelection(selection);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
    // Show it from its first line, also when it is taller than the screen.
    ref.current?.scrollIntoView?.({ block: 'start' });
  }, [waiting]);
  if (!waiting) return null;

  const { choice } = waiting;
  const close = (action: () => void) => {
    action();
    // A search can have hidden the card in the meantime.
    (document.getElementById(buttonId(selection, choice.id)) ?? document.getElementById(linkId(selection)))?.focus();
  };

  return (
    <div className="comparison-limit" role="alert" tabIndex={-1} ref={ref}>
      <p><strong>{c.limit.message[selection.kind](max)}</strong></p>
      <p>{c.limit.hint(choice.name)}</p>
      {max < MAX_COMPARED && (
        <p>{c.full.third(FULL_COMPARISON_PACKAGE)} <Link to={ROUTES.packages} className="underline">{c.full.see}</Link></p>
      )}
      <div className="comparison-limit-actions">
        {selected.map((current) => (
          <button
            type="button"
            key={current.id}
            className="compare-button"
            onClick={() => close(() => selection.swap(current.id, choice))}
          >
            {c.limit.replace(current.label)}
          </button>
        ))}
        <button type="button" className="compare-button" onClick={() => close(selection.keep)}>{c.limit.keep}</button>
      </div>
    </div>
  );
}

/** Link to the comparison page, with the number of selected items. */
export function CompareLink({ selection }: { selection: Selection }) {
  const c = useCopy().comparison;
  const { selected, max } = useSelection(selection);
  const isPrograms = selection.kind === 'programs';
  return (
    <Link
      id={linkId(selection)}
      className="compare-button compare-link"
      to={isPrograms ? ROUTES.compare : `${ROUTES.compare}?tab=universities`}
    >
      {c.open[selection.kind](selected.length, max)}
    </Link>
  );
}

/** What the buttons on a results page need below the results. */
export function CompareControls({ selection }: { selection: Selection }) {
  return (
    <>
      <SelectionStatus selection={selection} />
      <LimitMessage selection={selection} />
      <div className="comparison-jump">
        <CompareLink selection={selection} />
      </div>
    </>
  );
}
