import { useEffect, useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  explainResults,
  type ExplainResultsResponse,
  type ExplanationStatement,
} from '@/services/llm';
import { EXPLANATION_COPY as copy } from './copy';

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

const fallbackNotice = ({ fallback_reason }: ExplainResultsResponse): string | undefined =>
  fallback_reason && fallback_reason in copy.fallback
    ? copy.fallback[fallback_reason as keyof typeof copy.fallback]
    : undefined;

/** Explains one saved quiz result on request. Contract: docs/contracts.md */
export function ExplanationPanel({ quizResultId }: ExplanationPanelProps) {
  const [explanation, setExplanation] = useState<ExplainResultsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);

  // The button disappears once loaded, so move focus to the new content.
  useEffect(() => {
    if (explanation) headingRef.current?.focus();
  }, [explanation]);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      setExplanation(await explainResults(quizResultId));
    } catch (err) {
      setError(err instanceof Error ? err.message : copy.errors.generic);
    } finally {
      setLoading(false);
    }
  };

  const notice = explanation && fallbackNotice(explanation);

  return (
    <section className="mt-4 space-y-4">
      <p className="text-sm text-muted-foreground">{copy.disclaimer}</p>
      <p role="status" className={loading ? 'text-sm text-muted-foreground' : 'sr-only'}>
        {loading ? copy.loading : ''}
      </p>

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      {!explanation && (
        <Button variant="outline" onClick={load} disabled={loading}>
          {error ? copy.retry : copy.explain}
        </Button>
      )}

      {explanation && (
        <div className="space-y-4 rounded-lg border border-border/50 p-4">
          <div>
            <h4 ref={headingRef} tabIndex={-1} className="font-semibold text-lg">
              {copy.heading}
            </h4>
            <p className="text-sm text-muted-foreground">{copy.method[explanation.method]}</p>
          </div>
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

          {explanation.evidence.length > 0 && (
            <div>
              <h5 className="font-semibold text-sm">{copy.evidence}</h5>
              <ul className="space-y-1 text-sm text-muted-foreground">
                {explanation.evidence.map((item) => (
                  <li key={item.id}>
                    <span>{item.label}</span>: <span>{item.value}</span>{' '}
                    <Badge variant="secondary">{item.verified ? copy.verified : copy.notVerified}</Badge>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
