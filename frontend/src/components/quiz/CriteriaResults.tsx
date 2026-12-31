/** The results of quiz version 2, for universities and programs. Contract: docs/decisions/0018-quiz-v2-pages.md */
import { useId } from 'react';
import { Link } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { EstimateCosts } from '@/components/costs/EstimateCosts';
import { TrackDeadline } from '@/components/applications/TrackDeadline';
import { CompareButton } from '@/components/comparison/controls';
import { useFullAccess } from '@/hooks/use-full-access';
import { useCopy } from '@/i18n';
import { placeText } from '@/lib/comparison/programFacts';
import { programSelection, universitySelection, type Choice } from '@/lib/comparison/selection';
import { sortParts } from '@/lib/criteriaQuiz';
import { FULL_COMPARISON_PACKAGE } from '@/lib/packages';
import { ROUTES } from '@/lib/routes';
import type { ComparisonData, CriteriaPart, CriteriaResult, CriteriaResults as Results } from '@/types/quiz';
import './criteria.css';

function PartList({ title, parts }: { title: string; parts: CriteriaPart[] }) {
  const names = useCopy().quiz.v2.parts;
  const id = useId();
  if (parts.length === 0) return null;
  return (
    <div className="criteria-parts">
      <p id={id}><strong>{title}</strong></p>
      <ul aria-labelledby={id}>{parts.map((part) => <li key={part.id}>{names[part.id]}</li>)}</ul>
    </div>
  );
}

/** `isPaid`: the package includes the points, but these results are from before it. */
function AllCriteria({ parts, isPaid }: { parts: CriteriaPart[]; isPaid: boolean }) {
  const copy = useCopy();
  const texts = copy.quiz.v2;
  const number = (value: number) => value.toLocaleString(copy.meta.locale, { maximumFractionDigits: 1 });
  if (parts.length === 0) return null;
  const pointsOf = ({ status, points, max_points: max, locked }: CriteriaPart) => {
    if (status !== 'scored') return copy.comparison.unknown;
    if (!locked) return texts.pointsOf(number(points), number(max));
    if (isPaid) return texts.notShown;
    return <span className="criteria-locked"><Lock aria-hidden="true" />{texts.inPackage(FULL_COMPARISON_PACKAGE)}</span>;
  };
  return (
    <details className="criteria-all">
      <summary>{texts.allCriteria}</summary>
      <table>
        <thead>
          <tr><th scope="col">{texts.criterion}</th><th scope="col">{texts.points}</th></tr>
        </thead>
        <tbody>
          {parts.map((part) => (
            <tr key={part.id}>
              <th scope="row">{texts.parts[part.id]}</th>
              <td>{pointsOf(part)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {parts.some(({ locked }) => locked) && (
        <p>{isPaid ? texts.takeAgain : <Link to={ROUTES.packages}>{copy.comparison.full.see}</Link>}</p>
      )}
    </details>
  );
}

function ResultFacts({ result }: { result: CriteriaResult }) {
  const copy = useCopy();
  const { fields, v2 } = copy.quiz;
  const { unknown, values } = copy.comparison;
  if ('best_program' in result) {
    return (
      <>
        <p><strong>{fields.location}</strong> {placeText(copy, result.university_location)}</p>
        <p>{(result.rank === null ? v2.oneProgram : v2.bestProgram)(result.best_program.program_name)}</p>
        <p>{v2.matchingPrograms(result.matching_programs)}</p>
      </>
    );
  }
  const named = (kind: 'degree_level' | 'teaching_language', value: string | null) =>
    value ? values[kind][value.toLowerCase()] ?? value : unknown;
  return (
    <>
      <p><strong>{fields.university}</strong> {result.university_name}</p>
      <p><strong>{fields.location}</strong> {placeText(copy, result.university_location)}</p>
      <p><strong>{fields.degree}</strong> {named('degree_level', result.degree_level)}</p>
      <p><strong>{v2.duration}</strong> {result.duration_years ? v2.years(result.duration_years) : unknown}</p>
      <p><strong>{fields.language}</strong> {named('teaching_language', result.language)}</p>
    </>
  );
}

/** For the quiz's own kind of result: universities after the quick quiz, programs after the full one. */
function Compare({ result, programs }: { result: CriteriaResult; programs: Map<number, Choice> }) {
  if ('best_program' in result) {
    const { university_id: id, university_name: name } = result;
    return <CompareButton selection={universitySelection} choice={{ id, name, label: name }} />;
  }
  const choice = programs.get(result.program_id);
  return choice ? <CompareButton selection={programSelection} choice={choice} /> : null;
}

function Result({ result, programs, isPaid, heading: Heading }: {
  result: CriteriaResult;
  programs: Map<number, Choice>;
  isPaid: boolean;
  heading: 'h2' | 'h3';
}) {
  const texts = useCopy().quiz.v2;
  const { coverage, components, grades, notices } = result;
  const { matches, mismatches, unknowns } = sortParts(components, result.fit);
  return (
    <li className="match-card criteria-result" value={result.rank ?? undefined}>
      <Heading>{'best_program' in result ? result.university_name : result.program_name}</Heading>
      {result.sample_data && <p className="criteria-sample-tag">{texts.sampleTag}</p>}
      {result.rank !== null && (
        <p className="criteria-score">
          <span>{texts.rank(result.rank)}</span> <strong>{texts.score(Math.round(result.match_score))}</strong>
        </p>
      )}
      <p className="criteria-coverage">
        {coverage.answered > 0 ? texts.coverage(coverage.known, coverage.answered) : texts.coverageNone}
      </p>
      <ResultFacts result={result} />
      <PartList title={texts.matches} parts={matches} />
      <PartList title={texts.mismatches} parts={mismatches} />
      <PartList title={texts.unknowns} parts={unknowns} />
      {grades && <p>{texts.gradesLabel[grades]}</p>}
      {notices.map((notice) => <p key={notice} className="criteria-notice">{texts.notices[notice]}</p>)}
      <AllCriteria parts={components.filter(({ status }) => status !== 'not_asked')} isPaid={isPaid} />
      <Compare result={result} programs={programs} />
      {'program_id' in result && (
        <>
          <TrackDeadline programId={result.program_id} program={result.program_name} university={result.university_name} deadlines={result.application_deadlines} />
          <EstimateCosts program={result.program_name} university={result.university_name} />
        </>
      )}
    </li>
  );
}

const keyOf = (result: CriteriaResult) => ('best_program' in result ? result.university_id : result.program_id);

/** The same results with the points that the package includes now, which the saved comparison has. */
function withPointsOf(comparison: ComparisonData | undefined) {
  const kept = new Map((comparison?.programs ?? []).map((program) => [program.program_id, program]));
  return (result: CriteriaResult): CriteriaResult => {
    const same = 'program_id' in result ? kept.get(result.program_id) : undefined;
    // The comparison can be of another quiz, taken on another device.
    if (!same || same.rank !== result.rank || same.match_score !== result.match_score) return result;
    return { ...result, components: same.components as CriteriaPart[], fit: same.fit };
  };
}

export function CriteriaResults({ results, programs, comparison }: {
  results: Results;
  /** Those that can be compared. */
  programs: Map<number, Choice>;
  /** Of the full quiz. */
  comparison?: ComparisonData;
}) {
  const texts = useCopy().quiz.v2;
  const update = withPointsOf(comparison);
  const matches = results.matches.map(update);
  const unranked = results.unranked.map(update);
  // The full quiz gets its points from the comparison. The quick one is not kept on the server.
  const isQuick = [...matches, ...unranked].some((result) => 'best_program' in result);
  const isPaid = useFullAccess(isQuick && results.access === 'basic');
  const { filtered, without_programs: withoutPrograms } = results;
  // Then nothing is missing on our side.
  const hasNoAnswers = [...matches, ...unranked].every(({ coverage }) => coverage.answered === 0);
  return (
    <div className="matches-container">
      {[...matches, ...unranked].some((result) => result.sample_data) && (
        <p className="criteria-sample-notice">{texts.sampleNotice}</p>
      )}

      {matches.length > 0 ? (
        <ol className="criteria-results">
          {matches.map((result) => <Result key={keyOf(result)} result={result} programs={programs} isPaid={isPaid} heading="h2" />)}
        </ol>
      ) : (
        <p className="criteria-message">{unranked.length === 0 ? texts.noMatch : hasNoAnswers ? texts.noAnswers : texts.noneRanked}</p>
      )}

      {unranked.length > 0 && (
        <section className="criteria-section">
          <h2>{hasNoAnswers ? texts.noAnswersTitle : texts.unrankedTitle}</h2>
          <p>{hasNoAnswers ? texts.noAnswersIntro : texts.unrankedIntro}</p>
          <ul className="criteria-results">
            {unranked.map((result) => <Result key={keyOf(result)} result={result} programs={programs} isPaid={isPaid} heading="h3" />)}
          </ul>
        </section>
      )}

      {filtered.length > 0 && (
        <section className="criteria-section">
          <h2>{texts.filteredTitle}</h2>
          <ul className="criteria-filtered">
            {filtered.map(({ filter, removed, only }) => <li key={filter}>{texts.filtered[filter](removed, only)}</li>)}
          </ul>
        </section>
      )}

      {withoutPrograms > 0 && <p className="criteria-section">{texts.withoutPrograms(withoutPrograms)}</p>}
    </div>
  );
}
