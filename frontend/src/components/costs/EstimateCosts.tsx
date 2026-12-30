/** The button from a program to a new estimate. Contract: "Links from other pages" in docs/decisions/0036-cost-calculator.md */
import { useNavigate } from 'react-router-dom';
import { useCostCalculator } from '@/hooks/use-cost-calculator';
import { useCopy } from '@/i18n';
import { ROUTES } from '@/lib/routes';

export function EstimateCosts({ program, university, isQuiet = false }: {
  program: string;
  university: string;
  /** Looks like a link in a list. */
  isQuiet?: boolean;
}) {
  const copy = useCopy();
  const navigate = useNavigate();
  if (!useCostCalculator()) return null;
  const button = (
    <button
      type="button"
      className={isQuiet ? 'applications-quiet' : 'compare-button'}
      aria-label={copy.applications.named(copy.costs.estimate, copy.comparison.program(program, university))}
      onClick={() => navigate(ROUTES.costs, { state: { newEstimate: { program, university } } })}
    >
      {copy.costs.estimate}
    </button>
  );
  return isQuiet ? button : <div className="add-application">{button}</div>;
}
