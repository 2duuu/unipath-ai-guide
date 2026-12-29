/** The steps of a letter or a request, one button each. Contract: "Page /cv-and-letter-training/cv" in docs/decisions/0028-cv-and-letter-training.md */
import { Check } from 'lucide-react';
import { useCopy } from '@/i18n';

export function StepList<Step extends string>({ label, steps, names, open, isWritten, onOpen }: {
  label: string;
  steps: readonly Step[];
  names: Record<Step, string>;
  open: Step;
  isWritten: (step: Step) => boolean;
  onOpen: (step: Step) => void;
}) {
  const { cv } = useCopy().training;
  return (
    <nav aria-label={label} className="training-steps letter-steps">
      <ol>
        {steps.map((each, at) => {
          const isDone = isWritten(each);
          return (
            <li key={each}>
              <button
                type="button"
                className={isDone ? 'written' : undefined}
                aria-current={each === open ? 'step' : undefined}
                aria-label={isDone ? cv.written(names[each]) : names[each]}
                onClick={() => onOpen(each)}
              >
                <span className="training-step-mark">{isDone ? <Check /> : at + 1}</span>
                <span className="training-step-name">{names[each]}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
