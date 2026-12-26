import { useEffect, useRef, useState } from 'react';
import { CriteriaExplanation } from '@/components/llm/CriteriaExplanation';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  explainResults,
  type ExplainResultsResponse,
  type ExplanationError,
  type ExplanationEvidence,
  type ExplanationStatement,
} from '@/services/llm';
import { useCopy } from '@/i18n';

interface ExplanationPanelProps {
  quizResultId: number;
}

const StatementList = ({ title, items }: { title: string; items: string[] }) =>
  items.length > 0 ? (
    <div>
      <h6 className="font-semibold text-sm">{title}</h6>
      <ul className="list-disc list-inside text-sm text-muted-foreground">
        {items.map((item, index) => (
          <li key={index}>{item}</li>
        ))}
      </ul>
    </div>
  ) : null;

const texts = (statements: ExplanationStatement[]) => statements.map(({ text }) => text);

const PROFILE_PREFIX = 'profile.';

const isCatalogFact = ({ id }: ExplanationEvidence) => /^uni\.\d+\.fact\./.test(id);

/** Answers are option IDs such as "english_only". */
const displayValue = ({ id, value }: ExplanationEvidence) =>
  id.startsWith(PROFILE_PREFIX) ? value.replace(/_/g, ' ') : value;

/** Evidence grouped by source: the student's answers, then each university in ranking order. */
const groupEvidence = ({ evidence, universities }: ExplainResultsResponse, answersTitle: string) =>
  [
    { prefix: PROFILE_PREFIX, title: answersTitle },
    ...universities
      .filter((uni) => uni.university_id !== null)
      .map((uni) => ({ prefix: `uni.${uni.university_id}.`, title: uni.university_name })),
  ]
    .map((group) => ({
      ...group,
      items: evidence.filter((item) => item.id.startsWith(group.prefix)),
    }))
    .filter((group) => group.items.length > 0);

/** What a quiz version 1 result is based on. */
function ScoreExplanation({ explanation }: { explanation: ExplainResultsResponse }) {
  const copy = useCopy().explanation;
  const reason = explanation.fallback_reason;
  const notice =
    reason && reason in copy.fallback
      ? copy.fallback[reason as keyof typeof copy.fallback]
      : undefined;
  const groups = groupEvidence(explanation, copy.yourAnswers);
  return (
    <>
      {notice && <p className="text-sm">{notice}</p>}
      <p>{explanation.summary.text}</p>

      <ol className="space-y-4">
        {explanation.universities.map((uni) => (
          <li key={uni.rank} className="space-y-2">
            <h5 className="font-semibold">
              {uni.rank}. <span>{uni.university_name}</span>
            </h5>
            <StatementList title={copy.whyItFits} items={texts(uni.reasons)} />
            <StatementList title={copy.tradeoffs} items={texts(uni.tradeoffs)} />
            <StatementList title={copy.missingData} items={uni.missing_data} />
          </li>
        ))}
      </ol>

      {groups.length > 0 && (
        <div className="space-y-3">
          <h5 className="font-semibold">{copy.basis}</h5>
          {groups.map((group) => (
            <div key={group.prefix}>
              <h6 className="font-semibold text-sm">{group.title}</h6>
              <ul className="space-y-1 text-sm text-muted-foreground">
                {group.items.map((item) => (
                  <li key={item.id}>
                    <span>{item.label}</span>: <span>{displayValue(item)}</span>
                    {isCatalogFact(item) && !item.verified && (
                      <Badge variant="secondary" className="ml-2">
                        {copy.notVerified}
                      </Badge>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

/** Explains one saved quiz result on request. Contract: docs/contracts.md */
export function ExplanationPanel({ quizResultId }: ExplanationPanelProps) {
  const copy = useCopy().explanation;
  const { tryAgain } = useCopy().common;
  const [explanation, setExplanation] = useState<Awaited<ReturnType<typeof explainResults>> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isFinal, setIsFinal] = useState(false);
  const [loading, setLoading] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);

  // The button disappears once loaded, so move focus to the new content.
  useEffect(() => {
    if (explanation) headingRef.current?.focus();
  }, [explanation]);
  useEffect(() => {
    if (isFinal) errorRef.current?.focus();
  }, [isFinal]);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      setExplanation(await explainResults(quizResultId));
    } catch (err) {
      setError(err instanceof Error ? err.message : copy.errors.generic);
      setIsFinal((err as ExplanationError | null)?.isFinal === true);
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="mt-4 space-y-4">
      <p className="text-sm text-muted-foreground">{copy.disclaimer}</p>
      <p role="status" className={loading ? 'text-sm text-muted-foreground' : 'sr-only'}>
        {loading ? copy.loading : ''}
      </p>

      {error && (
        <p ref={errorRef} tabIndex={-1} role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      {!explanation && !isFinal && (
        <Button variant="outline" onClick={load} disabled={loading}>
          {error ? tryAgain : copy.explain}
        </Button>
      )}

      {explanation && (
        <div className="space-y-4 rounded-lg border border-border/50 p-4">
          <div>
            <h4 ref={headingRef} tabIndex={-1} className="font-semibold text-lg">
              {copy.heading}
            </h4>
            <p className="text-sm text-muted-foreground">
              {explanation.schema_version === '2' ? copy.criteria.intro : copy.method[explanation.method]}
            </p>
          </div>
          {explanation.schema_version === '2'
            ? <CriteriaExplanation explanation={explanation} />
            : <ScoreExplanation explanation={explanation} />}
        </div>
      )}
    </section>
  );
}
