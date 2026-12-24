/** One question of quiz version 2, with native controls. Contract: docs/decisions/0018-quiz-v2-pages.md */
import { useId, useRef, type ReactNode } from 'react';
import { useCopy } from '@/i18n';
import { lacksGradeRange, toggle, toggleField } from '@/lib/criteriaQuiz';
import type { AnswerValue, FieldsAnswer, GradesAnswer, LanguageLevel, PlaceAnswer, Question } from '@/types/quiz';
import './criteria.css';

interface OptionProps {
  type: 'radio' | 'checkbox';
  /** Shared by the radio buttons of one group. */
  name: string;
  label: string;
  description?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: () => void;
}

function Option({ type, name, label, description, checked, disabled, onChange }: OptionProps) {
  const id = useId();
  const hasDescription = Boolean(description) && description !== label;
  return (
    <label className="criteria-option">
      <input
        type={type}
        name={name}
        checked={checked}
        disabled={disabled}
        onChange={onChange}
        aria-labelledby={`${id}-label`}
        aria-describedby={hasDescription ? `${id}-description` : undefined}
      />
      <span className="criteria-option-text">
        <span id={`${id}-label`} className="criteria-option-label">{label}</span>
        {hasDescription && <span id={`${id}-description`} className="criteria-option-description">{description}</span>}
      </span>
    </label>
  );
}

/** A group that belongs to the answer above it. */
function SubGroup({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <div role="group" aria-labelledby={id} className="criteria-subgroup">
      <p id={id} className="criteria-subgroup-title">{title}</p>
      <div className="criteria-options">{children}</div>
    </div>
  );
}

interface Props {
  question: Question;
  answer: AnswerValue | undefined;
  /** undefined removes the answer. */
  onChange: (answer: AnswerValue | undefined) => void;
}

export function CriteriaQuestion({ question, answer, onChange }: Props) {
  const texts = useCopy().quiz.v2;
  const id = useId();
  const group = useRef<HTMLDivElement>(null);
  const { type, options = [], labels = {}, descriptions = {}, max_selections: max = Infinity, exclusive = [] } = question;

  let count = 0;
  let controls: ReactNode;

  const radios = (selected: string | undefined, choose: (option: string) => void) => (
    <div className="criteria-options">
      {options.map((option) => (
        <Option
          key={option}
          type="radio"
          name={id}
          label={labels[option]}
          description={descriptions[option]}
          checked={selected === option}
          onChange={() => choose(option)}
        />
      ))}
    </div>
  );
  const checkboxes = (chosen: string[], choose: (option: string) => void) => {
    count = chosen.length;
    // "Anywhere" would be hard to find at the end of a long list of countries.
    const ordered = options.includes('anywhere') ? ['anywhere', ...options.filter((option) => option !== 'anywhere')] : options;
    return (
      <div className="criteria-options several">
        {ordered.map((option) => (
          <Option
            key={option}
            type="checkbox"
            name={id}
            label={labels[option]}
            description={descriptions[option]}
            checked={chosen.includes(option)}
            disabled={count >= max && !chosen.includes(option) && !exclusive.includes(option)}
            onChange={() => choose(option)}
          />
        ))}
      </div>
    );
  };

  if (type === 'text') {
    return (
      <div className="question-container">
        <h2 className="question-text criteria-question"><label htmlFor={id}>{question.question}</label></h2>
        <input
          id={id}
          type="text"
          className="text-input criteria-text"
          value={(answer as string) ?? ''}
          maxLength={question.max_length}
          onChange={(event) => onChange(event.target.value || undefined)}
        />
      </div>
    );
  }

  if (type === 'multiple_choice') {
    const chosen = (answer as string[]) ?? [];
    controls = checkboxes(chosen, (option) => {
      const next = toggle(chosen, option, exclusive);
      onChange(next.length > 0 ? next : undefined);
    });
  } else if (type === 'fields') {
    const fields = (answer as FieldsAnswer) ?? { options: [], main: undefined };
    controls = (
      <>
        {checkboxes(fields.options, (option) => {
          const next = toggleField(fields, option);
          onChange(next.options.length > 0 ? next : undefined);
        })}
        {fields.options.length > 1 && (
          <SubGroup title={texts.mainField}>
            {options.filter((option) => fields.options.includes(option)).map((option) => (
              <Option
                key={option}
                type="radio"
                name={`${id}-main`}
                label={labels[option]}
                checked={fields.main === option}
                onChange={() => onChange({ ...fields, main: option })}
              />
            ))}
          </SubGroup>
        )}
      </>
    );
  } else if (type === 'grades') {
    const { diploma, range } = (answer as GradesAnswer) ?? {};
    const ranges = question.ranges?.[diploma] ?? [];
    controls = (
      <>
        {radios(diploma, (option) => onChange({ diploma: option }))}
        {ranges.length > 0 && (
          <SubGroup key={diploma} title={texts.gradeRange}>
            {ranges.map((each) => (
              <Option
                key={each}
                type="radio"
                name={`${id}-range`}
                label={question.range_labels?.[diploma]?.[each] ?? each}
                checked={range === each}
                onChange={() => onChange({ diploma, range: each })}
              />
            ))}
          </SubGroup>
        )}
      </>
    );
  } else if (type === 'languages') {
    const known = (answer as LanguageLevel[]) ?? [];
    count = known.length;
    const setLevel = (language: string, level: string) => {
      const others = known.filter((each) => each.language !== language);
      const next = level ? [...others, { language, level }] : others;
      onChange(next.length > 0 ? next : undefined);
    };
    controls = (
      <div className="criteria-languages">
        {options.map((language) => {
          const level = known.find((each) => each.language === language)?.level ?? '';
          return (
            <div key={language} className="criteria-language">
              <label htmlFor={`${id}-${language}`}>{labels[language]}</label>
              <select
                id={`${id}-${language}`}
                value={level}
                disabled={!level && count >= max}
                onChange={(event) => setLevel(language, event.target.value)}
              >
                <option value="">{texts.noLevel}</option>
                {question.levels?.map((each) => <option key={each} value={each}>{texts.levels[each] ?? each}</option>)}
              </select>
            </div>
          );
        })}
      </div>
    );
  } else if (type === 'place') {
    const { kind, cities = [] } = (answer as PlaceAnswer) ?? {};
    controls = (
      <>
        {radios(kind, (option) => onChange({ kind: option }))}
        {kind === 'cities' && (
          <SubGroup title={texts.cities}>
            {question.cities?.map((city) => (
              <Option
                key={city}
                type="checkbox"
                name={`${id}-cities`}
                label={city}
                checked={cities.includes(city)}
                onChange={() => onChange({ kind, cities: toggle(cities, city) })}
              />
            ))}
          </SubGroup>
        )}
      </>
    );
  } else {
    controls = radios(answer as string, onChange);
  }

  // A chosen radio button cannot be cleared by clicking it again.
  const canClear = answer !== undefined && (type === 'choice' || type === 'grades' || type === 'place');
  const clear = () => {
    group.current?.querySelector<HTMLInputElement>('input[type="radio"]')?.focus();
    onChange(undefined);
  };
  const hint = lacksGradeRange(question, answer) ? texts.gradeRangeMissing : count >= max ? texts.limit(max) : '';

  return (
    <div className="question-container">
      <h2 id={`${id}-question`} className="question-text criteria-question">{question.question}</h2>
      <div role="group" aria-labelledby={`${id}-question`} ref={group}>{controls}</div>
      <p role="status" className="criteria-hint">{hint}</p>
      {canClear && <button type="button" className="criteria-clear" onClick={clear}>{texts.clearAnswer}</button>}
    </div>
  );
}
