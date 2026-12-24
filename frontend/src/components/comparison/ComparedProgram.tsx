/** One program in a comparison: its score parts, strong and weak points, and catalog facts. */
import { useCopy } from '@/i18n';
import {
  closenessText, componentName, componentScore, FACTS, noteText, pointTexts,
} from '@/lib/comparison/text';
import type { ComparisonComponent, ComparisonData, ComparisonProgram } from '@/types/quiz';
import { FactList } from './FactList';

function Component({ component }: { component: ComparisonComponent }) {
  const copy = useCopy();
  const { status, points, max_points: max } = component;
  const note = noteText(copy, component);
  return (
    <li>
      <div className="breakdown-label">
        <span>{componentName(copy, component)}</span>{' '}
        <strong className={status}>{componentScore(copy, component)}</strong>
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
        <p className="comparison-missing">{c.none}</p>
      )}
    </>
  );
}

export function ComparedProgram({ program, results }: { program: ComparisonProgram; results: ComparisonData }) {
  const copy = useCopy();
  const c = copy.comparison;
  const headingId = `compared-program-${program.program_id}`;
  return (
    <article className="compared-program" aria-labelledby={headingId}>
      <div className="compared-summary">
        <div>
          <h3 id={headingId}>{program.program_name}</h3>
          <p className="compared-university">{program.university_name}</p>
        </div>
        <dl className="compared-score">
          <div>
            <dt>{c.scoreLabel}</dt>
            <dd className="compared-index">{program.match_score.toFixed(0)}</dd>
          </div>
          <div>
            <dt>{c.rankLabel}</dt>
            <dd>{c.rank(program.rank, results.total)}</dd>
          </div>
        </dl>
        <p className="compared-closeness">{closenessText(copy, program, results.programs[0].match_score)}</p>
      </div>
      <div className="compared-breakdown">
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
      <FactList title={c.factsTitle} keys={FACTS} facts={program.facts} website={program.official_url} />
    </article>
  );
}
