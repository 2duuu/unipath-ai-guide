/** One program in a comparison: its score parts, what fits and what does not, and catalog facts. */
import type { CSSProperties } from 'react';
import { Lock } from 'lucide-react';
import { EstimateCosts } from '@/components/costs/EstimateCosts';
import { TrackDeadline } from '@/components/applications/TrackDeadline';
import { useCopy } from '@/i18n';
import { FULL_COMPARISON_PACKAGE } from '@/lib/packages';
import { DEADLINES } from '@/lib/comparison/programFacts';
import type { List, Part, View } from '@/lib/comparison/view';
import type { ComparisonProgram, KnownDeadline } from '@/types/quiz';
import { FactList } from './FactList';

function PartItem({ part: { name, score, status, points, max, note } }: { part: Part }) {
  return (
    <li>
      <div className="breakdown-label">
        <span>{name}</span>{' '}
        <strong className={status}>{score}</strong>
      </div>
      <div className="breakdown-track" aria-hidden="true">
        <div
          className={`breakdown-bar ${status}`}
          style={{ width: `${points === null ? 0 : Math.min(100, (points / max) * 100)}%` }}
        />
      </div>
      {note && <p className="breakdown-note">{note}</p>}
    </li>
  );
}

/** Without the full comparison: a lock instead of the points. What is unknown says so. */
function ClosedPart({ part: { name, score, isLocked, note } }: { part: Part }) {
  const { full } = useCopy().comparison;
  return (
    <li>
      <span>{name}</span>{' '}
      {isLocked ? (
        <span>
          <Lock aria-hidden="true" />
          <span className="sr-only">{full.includedIn(FULL_COMPARISON_PACKAGE)}</span>
        </span>
      ) : <span className="comparison-missing">{score}</span>}
      {note && <p className="breakdown-note">{note}</p>}
    </li>
  );
}

function Points({ title, items }: List) {
  const c = useCopy().comparison;
  return (
    <>
      <h4>{title}</h4>
      {items.length ? (
        <ul className="comparison-points">{items.map((item) => <li key={item}>{item}</li>)}</ul>
      ) : (
        <p className="comparison-missing">{c.none}</p>
      )}
    </>
  );
}

export function ComparedProgram({ program, view }: { program: ComparisonProgram; view: View }) {
  const c = useCopy().comparison;
  const headingId = `compared-program-${program.program_id}`;
  const parts = view.parts(program);
  const open = view.isFull ? parts : parts.filter(({ id }) => id === 'field');
  const closed = view.isFull ? [] : parts.filter(({ id }) => id !== 'field');
  const lists = view.lists(program);
  const care = view.care(program);
  const tag = view.tag(program);
  const coverage = view.coverage(program);
  const closeness = view.closeness(program);
  // The same for every program, so that their rows line up.
  const rows = {
    '--parts': Math.max(1, parts.length), '--lists': lists.length + (view.isCriteria ? 1 : 0), '--facts': view.facts.length,
  } as CSSProperties;
  return (
    <article className="compared-program" aria-labelledby={headingId} style={rows}>
      <div className="compared-summary">
        <div>
          <h3 id={headingId}>{program.program_name}</h3>
          <p className="compared-university">{program.university_name}</p>
          {tag && <p className="compared-tag">{tag}</p>}
        </div>
        <dl className="compared-score">
          <div>
            <dt>{c.scoreLabel}</dt>
            <dd className={program.match_score === null ? undefined : 'compared-index'}>{view.index(program)}</dd>
          </div>
          <div>
            <dt>{c.rankLabel}</dt>
            <dd>{view.place(program)}</dd>
          </div>
        </dl>
        {coverage && <p className="compared-closeness">{coverage}</p>}
        {closeness && <p className="compared-closeness">{closeness}</p>}
        <TrackDeadline
          programId={program.program_id}
          program={program.program_name}
          university={program.university_name}
          deadlines={program.facts[DEADLINES]?.value as KnownDeadline[] | null}
        />
        <EstimateCosts program={program.program_name} university={program.university_name} />
      </div>
      <div className="compared-breakdown">
        <h4>{c.breakdown}</h4>
        {parts.length ? (
          <>
            {open.length > 0 && (
              <ul className="breakdown" style={{ '--parts': open.length } as CSSProperties}>
                {open.map((part) => <PartItem key={part.id} part={part} />)}
              </ul>
            )}
            {closed.length > 0 && (
              <ul className="breakdown-closed" style={{ '--parts': closed.length } as CSSProperties}>
                {closed.map((part) => <ClosedPart key={part.id} part={part} />)}
              </ul>
            )}
          </>
        ) : (
          <p className="comparison-missing">{c.none}</p>
        )}
      </div>
      {lists.map((list) => <div key={list.title}><Points {...list} /></div>)}
      {/* Version 1 has a note at each part instead. */}
      {view.isCriteria && <div>{care.items.length > 0 && <Points {...care} />}</div>}
      <FactList title={c.factsTitle} keys={view.facts} facts={program.facts} website={program.official_url} />
    </article>
  );
}
