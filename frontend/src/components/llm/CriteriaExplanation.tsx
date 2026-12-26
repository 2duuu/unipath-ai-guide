import { Badge } from '@/components/ui/badge';
import { useCopy } from '@/i18n';
import type { CriteriaExplanation as Explanation, CriteriaUniversity } from '@/services/llm';

type Outcome = 'matches' | 'mismatches';

/** Decimals would only look more certain than they are. */
const amountOf = ({ yearly_cost_eur: cost }: CriteriaUniversity) => (cost === null ? null : Math.round(cost));

const showsCost = (uni: CriteriaUniversity) =>
  amountOf(uni) !== null && [...uni.matches, ...uni.mismatches].includes('cost');

/** The sentence for a part, or its name if there is none. */
function usePartText(uni: CriteriaUniversity) {
  const copy = useCopy();
  const { parts, gradesLabel } = copy.quiz.v2;
  const texts = copy.explanation.criteria;
  const field = uni.program?.field;
  const fieldName = field && field !== 'other' && copy.comparison.values.quiz_field[field as keyof typeof copy.comparison.values.quiz_field];
  const amount = amountOf(uni);

  return (part: string, outcome?: Outcome): string => {
    if (part === 'grades' && uni.grades) return gradesLabel[uni.grades];
    if (outcome && part === 'cost' && amount !== null) return texts.cost[outcome](copy.format.number(amount));
    if (outcome === 'matches' && part === 'field' && fieldName) return texts.mainField(fieldName);
    return (outcome && texts[outcome][part]) || parts[part];
  };
}

function PartList({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div>
      <h6 className="font-semibold text-sm">{title}</h6>
      <ul className="list-disc list-inside text-sm text-muted-foreground">
        {items.map((item) => <li key={item}>{item}</li>)}
      </ul>
    </div>
  );
}

function ExplainedUniversity({ uni }: { uni: CriteriaUniversity }) {
  const copy = useCopy();
  const labels = copy.quiz.v2;
  const textFor = usePartText(uni);
  // Once: in its list, or on its own.
  const isGradesListed = [...uni.matches, ...uni.mismatches, ...uni.unknowns].includes('grades');
  return (
    <>
      {uni.program && <p className="text-sm">{labels.bestProgram(uni.program.program_name)}</p>}
      {uni.sample_data && <Badge variant="secondary">{labels.sampleTag}</Badge>}
      <PartList title={labels.matches} items={uni.matches.map((part) => textFor(part, 'matches'))} />
      <PartList title={labels.mismatches} items={uni.mismatches.map((part) => textFor(part, 'mismatches'))} />
      <PartList title={labels.unknowns} items={uni.unknowns.map((part) => textFor(part))} />
      {uni.grades && !isGradesListed && <p className="text-sm">{labels.gradesLabel[uni.grades]}</p>}
      {uni.notices.map((notice) => <p key={notice} className="text-sm">{labels.notices[notice]}</p>)}
    </>
  );
}

/** The universities of a quiz version 2 result. Contract: docs/decisions/0028-free-explanations.md, "The page" */
export function CriteriaExplanation({ explanation: { universities } }: { explanation: Explanation }) {
  const texts = useCopy().explanation.criteria;
  if (universities.length === 0) return <p>{texts.empty}</p>;
  return (
    <>
      <ol className="space-y-4">
        {universities.map((uni) => (
          <li key={uni.rank} className="space-y-2">
            <h5 className="font-semibold">
              {uni.rank}. <span>{uni.university_name}</span>
            </h5>
            {uni.status === 'explained'
              ? <ExplainedUniversity uni={uni} />
              : <p className="text-sm">{texts.notExplained[uni.status]}</p>}
          </li>
        ))}
      </ol>
      {universities.some(showsCost) && <p className="text-sm text-muted-foreground">{texts.costNote}</p>}
    </>
  );
}
