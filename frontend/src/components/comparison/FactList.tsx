/** Catalog facts with their verification status and a link to the official website. */
import { useCopy } from '@/i18n';
import { DEADLINES } from '@/lib/comparison/programFacts';
import { factText, isKnown, statusText } from '@/lib/comparison/text';
import { dayOf } from '@/lib/deadlines';
import type { ComparisonFact } from '@/types/quiz';

/** Facts that say that something exists, not that each student gets it. */
const NOT_FOR_ALL = ['dorm', 'scholarship'];

export function FactList({ title, keys, facts, website }: {
  title: string;
  keys: string[];
  facts: Record<string, ComparisonFact>;
  website: string | null;
}) {
  const copy = useCopy();
  const c = copy.comparison;
  return (
    <div className="compared-fact-list">
      <h4>{title}</h4>
      <dl className="compared-facts">
        {keys.map((key) => (
          <div key={key}>
            <dt>{c.facts[key]}</dt>
            <dd className={isKnown(facts[key]) ? undefined : 'comparison-missing'}>
              {factText(copy, key, facts[key])}
              {isKnown(facts[key]) && (
                <> <span className={`fact-status ${facts[key].status}`}>{statusText(copy, facts[key])}</span></>
              )}
              {facts[key]?.source_url && (
                <span className="fact-source">
                  {facts[key].academic_year}{' '}
                  {facts[key].retrieved_at && `(${c.readOn(copy.format.date(dayOf(facts[key].retrieved_at)))}) `}
                  <a href={facts[key].source_url} target="_blank" rel="noopener noreferrer" aria-label={c.criteria.sourceOf(c.facts[key])}>
                    {c.criteria.source}
                  </a>
                </span>
              )}
              {key === DEADLINES && isKnown(facts[key]) && <span className="fact-source">{c.deadlines.check}</span>}
              {NOT_FOR_ALL.includes(key) && facts[key]?.value === true && <span className="fact-source">{c.notEveryStudent}</span>}
            </dd>
          </div>
        ))}
      </dl>
      {website && (
        <p>
          <a href={website} target="_blank" rel="noopener noreferrer">{c.website}</a>
        </p>
      )}
    </div>
  );
}
