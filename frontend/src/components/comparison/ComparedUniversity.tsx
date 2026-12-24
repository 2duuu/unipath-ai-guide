/** One university in a comparison: catalog facts and the student's own matches there. */
import { useCopy } from '@/i18n';
import { byRank, UNIVERSITY_FACTS, valueLabel } from '@/lib/comparison/text';
import { isCriteriaComparison } from '@/lib/comparison/view';
import type { University } from '@/services/universities';
import type { ComparisonData } from '@/types/quiz';
import { FactList } from './FactList';

export function ComparedUniversity({ university, results: kept }: {
  university: University;
  /** null: the student has no full quiz results. */
  results: ComparisonData | null | 'loading';
}) {
  const copy = useCopy();
  const c = copy.comparison;
  const headingId = `compared-university-${university.id}`;
  const results = kept === 'loading' ? null : kept;
  const matches = byRank((results?.programs ?? []).filter((program) => program.university_id === university.id));
  const fieldNames = results && isCriteriaComparison(results) ? 'quiz_field' : 'field';
  const fields = [...new Set(matches.flatMap(({ field }) => (field ? [valueLabel(copy, fieldNames, field)] : [])))];

  return (
    <article className="compared-program compared-university-card" aria-labelledby={headingId}>
      <div className="compared-summary">
        <h3 id={headingId}>{university.name}</h3>
      </div>
      <div>
        <h4>{c.universities.matches}</h4>
        {matches.length ? (
          <>
            <p>{c.universities.count(matches.length)}</p>
            <p>
              {matches[0].rank === null
                ? c.criteria.noneScored : c.universities.best(matches[0].program_name, matches[0].rank, results.total)}
            </p>
            {fields.length > 0 && <p>{c.universities.fields(fields.join(', '))}</p>}
          </>
        ) : (
          <p>{kept === 'loading' ? c.kept.loading : results ? c.universities.noMatches : c.universities.noResults}</p>
        )}
      </div>
      <FactList
        title={c.universities.factsTitle}
        keys={UNIVERSITY_FACTS}
        facts={university.comparison.facts}
        website={university.comparison.official_url}
      />
    </article>
  );
}
