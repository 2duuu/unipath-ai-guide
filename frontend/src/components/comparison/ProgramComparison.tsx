/** Side-by-side comparison of up to three programs from the full quiz's results. */
import { useEffect, useRef, useState } from 'react';
import { useCopy } from '@/i18n';
import { MAX_COMPARED, type ProgramComparisonState } from '@/hooks/useProgramComparison';
import {
  closenessText, componentName, componentScore, FACTS, factText, isKnown, noteText, pointTexts, statusText,
} from '@/lib/comparison/text';
import type { ComparisonComponent, ComparisonProgram } from '@/types/quiz';
import { ComparisonExports } from './ComparisonExports';
import './comparison.css';

export const COMPARISON_HEADING_ID = 'program-comparison-heading';

/** Move to the comparison without putting anything in the URL. */
export const focusComparison = () => document.getElementById(COMPARISON_HEADING_ID)?.focus();

const addButtonId = (programId: number) => `compare-program-${programId}`;

/** The button on a program card. */
export function CompareButton({ comparison, programId }: { comparison: ProgramComparisonState; programId: number }) {
  const c = useCopy().comparison;
  const program = comparison.find(programId);
  if (!program) return null;
  const isSelected = comparison.selected.includes(programId);
  const action = isSelected ? c.remove : c.add;
  return (
    <button
      type="button"
      id={addButtonId(programId)}
      className={`compare-button ${isSelected ? 'selected' : ''}`}
      aria-label={c.withProgram(action, program.program_name, program.university_name)}
      onClick={() => (isSelected ? comparison.remove(programId) : comparison.add(programId))}
    >
      {action}
    </button>
  );
}

function LimitMessage({ comparison }: { comparison: ProgramComparisonState }) {
  const c = useCopy().comparison;
  const ref = useRef<HTMLDivElement>(null);
  const { waiting, selected, find } = comparison;
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
    // Show it from its first line, also when it is taller than the screen.
    ref.current?.scrollIntoView?.({ block: 'start' });
  }, [waiting]);
  const program = find(waiting.id);

  const keep = () => {
    comparison.keep();
    document.getElementById(addButtonId(waiting.id))?.focus();
  };

  return (
    <div className="comparison-limit" role="alert" tabIndex={-1} ref={ref}>
      <p><strong>{c.limit.message(MAX_COMPARED)}</strong></p>
      <p>{c.limit.hint(program?.program_name ?? '')}</p>
      <div className="comparison-limit-actions">
        {selected.map(find).map((current) => current && (
          <button
            type="button"
            key={current.program_id}
            className="compare-button"
            onClick={() => {
              comparison.replace(current.program_id);
              focusComparison();
            }}
          >
            {c.limit.replace(current.program_name, current.university_name)}
          </button>
        ))}
        <button type="button" className="compare-button" onClick={keep}>{c.limit.keep}</button>
      </div>
    </div>
  );
}

function Component({ component }: { component: ComparisonComponent }) {
  const copy = useCopy();
  const { status, points, max_points: max } = component;
  const note = noteText(copy, component);
  return (
    <li>
      <div className="breakdown-label">
        <span>{componentName(copy, component)}</span>{' '}
        <strong>{componentScore(copy, component)}</strong>
      </div>
      <div className="breakdown-track" aria-hidden="true">
        <div
          className={`breakdown-bar ${status}`}
          style={{ width: `${status === 'not_scored' ? 0 : Math.min(100, (points / max) * 100)}%` }}
        />
      </div>
      {note && <p className="breakdown-note">{note}</p>}
    </li>
  );
}

function Points({ title, items }: { title: string; items: string[] }) {
  const c = useCopy().comparison;
  return (
    <>
      <h4>{title}</h4>
      {items.length ? (
        <ul className="comparison-points">{items.map((item) => <li key={item}>{item}</li>)}</ul>
      ) : (
        <p>{c.none}</p>
      )}
    </>
  );
}

function ComparedProgram({ program, comparison, onRemove }: {
  program: ComparisonProgram;
  comparison: ProgramComparisonState;
  onRemove: () => void;
}) {
  const copy = useCopy();
  const c = copy.comparison;
  const headingId = `compared-program-${program.program_id}`;
  return (
    <article className="compared-program" aria-labelledby={headingId}>
      <div className="compared-summary">
        <h3 id={headingId}>{program.program_name}</h3>
        <p className="compared-university">{program.university_name}</p>
        <button
          type="button"
          className="compare-button selected"
          aria-label={c.withProgram(c.remove, program.program_name, program.university_name)}
          onClick={onRemove}
        >
          {c.remove}
        </button>
        <dl className="compared-score">
          <div>
            <dt>{c.scoreLabel}</dt>
            <dd className="compared-index">{program.match_score.toFixed(0)}</dd>
          </div>
          <div>
            <dt>{c.rankLabel}</dt>
            <dd>{c.rank(program.rank, comparison.data.total)}</dd>
          </div>
        </dl>
        <p>{closenessText(copy, program, comparison.data.programs[0].match_score)}</p>
      </div>
      <div>
        <h4>{c.breakdown}</h4>
        <ul className="breakdown">
          {program.components.map((component) => <Component key={component.id} component={component} />)}
        </ul>
      </div>
      <div>
        <Points title={c.strengths} items={pointTexts(copy, program.strengths)} />
      </div>
      <div>
        <Points title={c.weaknesses} items={pointTexts(copy, program.weaknesses)} />
      </div>
      <div>
        <h4>{c.factsTitle}</h4>
        <dl className="compared-facts">
          {FACTS.map((key) => (
            <div key={key}>
              <dt>{c.facts[key]}</dt>
              <dd>
                {factText(copy, key, program.facts[key])}
                {isKnown(program.facts[key]) && (
                  <> <span className="fact-status">{statusText(copy, program.facts[key])}</span></>
                )}
              </dd>
            </div>
          ))}
        </dl>
        {program.official_url && (
          <p>
            <a href={program.official_url} target="_blank" rel="noopener noreferrer">{c.website}</a>
          </p>
        )}
      </div>
    </article>
  );
}

export function ProgramComparison({ comparison, snapshot, onSignIn }: {
  comparison: ProgramComparisonState;
  snapshot: string;
  /** Called before the page changes to the login page. */
  onSignIn: () => void;
}) {
  const copy = useCopy();
  const c = copy.comparison;
  const { data, selected, waiting, status, find } = comparison;
  // Screen readers announce text that changes, not text that is there from the start.
  const [announced, setAnnounced] = useState('');
  const message = status?.(copy) ?? '';
  useEffect(() => setAnnounced(message), [message]);
  if (!data?.programs.length) return null;
  const programs = selected.map(find).filter(Boolean);

  return (
    <section className="comparison" aria-labelledby={COMPARISON_HEADING_ID}>
      <h2 id={COMPARISON_HEADING_ID} tabIndex={-1}>{c.title}</h2>
      <p>{c.intro(MAX_COMPARED)}</p>
      <p>{c.scoreMeaning} <strong>{c.notAdmission}</strong></p>
      <p role="status" className="comparison-status">{announced}</p>

      {waiting !== null && <LimitMessage comparison={comparison} />}

      {programs.length === 0 ? (
        <div className="comparison-empty">
          <p><strong>{c.empty}</strong></p>
          <p>{c.emptyHint}</p>
        </div>
      ) : (
        <>
          <div className="compared-programs" role="group" aria-label={c.listLabel} tabIndex={0}>
            {programs.map((program) => (
              <ComparedProgram
                key={program.program_id}
                program={program}
                comparison={comparison}
                onRemove={() => {
                  comparison.remove(program.program_id);
                  focusComparison();
                }}
              />
            ))}
          </div>
          {programs.length === 1 && <p>{c.onlyOne}</p>}
          <p className="comparison-small">{c.factsNote} {c.about.unknown} {c.rounded}</p>
        </>
      )}

      <ComparisonExports key={snapshot} data={data} selected={selected} snapshot={snapshot} onSignIn={onSignIn} />
    </section>
  );
}
