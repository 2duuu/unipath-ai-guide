import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Check, CircleAlert } from "lucide-react";
import { ExampleScene } from "@/components/landing/ExampleScene";
import { useOnScreen } from "@/hooks/use-on-screen";
import { useCopy } from "@/i18n";
import { prefersStill } from "@/lib/motion";

// Invented numbers, and the page says so.
const COSTS = [11900, 8900];
const LIMITS = [9000, 12000, 15000];
/** The most that the bar shows. */
const WIDEST = 16000;
/** What is chosen of field, country and limit: first over the budget, then everything fits. */
const START = [1, 1, 0];
const END = [0, 0, 1];

const share = (amount: number) => `${(amount / WIDEST) * 100}%`;

/** An amount that counts up or down to the next one. */
function useCounted(first: number) {
  const [shown, setShown] = useState(first);
  const now = useRef(first);
  const frame = useRef(0);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  const countTo = useCallback((amount: number) => {
    cancelAnimationFrame(frame.current);
    const from = now.current;
    const start = performance.now();
    const count = () => {
      const part = prefersStill() ? 1 : Math.min(1, (performance.now() - start) / 800);
      now.current = Math.round(from + (amount - from) * (1 - (1 - part) ** 3));
      setShown(now.current);
      if (part < 1) frame.current = requestAnimationFrame(count);
    };
    count();
  }, []);
  return [shown, countTo] as const;
}

/** One question whose answers are radio buttons: one stop for the keyboard, and the arrows choose. */
function Question({ name, choices, chosen, tapped, onChoose }: {
  name: string;
  choices: string[];
  chosen: number;
  /** The choice that the example is about to take by itself. */
  tapped: number | null;
  onChoose: (choice: number) => void;
}) {
  const id = useId();
  const group = useRef<HTMLDivElement>(null);
  const move = (event: KeyboardEvent) => {
    const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (!by) return;
    event.preventDefault();
    const next = (chosen + by + choices.length) % choices.length;
    onChoose(next);
    (group.current!.children[next] as HTMLElement).focus();
  };
  return (
    <div>
      <p className="question" id={id}>{name}</p>
      <div className="chips" role="radiogroup" aria-labelledby={id} ref={group} onKeyDown={move}>
        {choices.map((choice, index) => (
          <button
            key={index}
            type="button"
            role="radio"
            aria-checked={index === chosen}
            tabIndex={index === chosen ? 0 : -1}
            className={index === tapped ? "tap" : undefined}
            onClick={() => onChoose(index)}
          >
            {choice}
          </button>
        ))}
      </div>
    </div>
  );
}

const ExampleSection = () => {
  const copy = useCopy();
  const t = copy.example;
  const { money } = copy.format;
  const [chosen, setChosen] = useState(() => (prefersStill() ? END : START));
  const [tapped, setTapped] = useState<number | null>(null);
  const [hasChosen, setHasChosen] = useState(false);
  const [isDone, setIsDone] = useState(prefersStill);
  const [shown, countTo] = useCounted(COSTS[chosen[1]]);
  const [card, isOnScreen] = useOnScreen<HTMLDivElement>(0.6);

  const take = useCallback((question: number, choice: number) => {
    setChosen((before) => before.map((each, index) => (index === question ? choice : each)));
    if (question === 1) countTo(COSTS[choice]);
  }, [countTo]);

  // It plays once. It stops for good when the visitor chooses something.
  useEffect(() => {
    if (!isOnScreen || isDone) return;
    const timers = END.flatMap((choice, question) => [
      setTimeout(() => setTapped(question), 900 + question * 1700),
      setTimeout(() => {
        setTapped(null);
        take(question, choice);
        if (question === END.length - 1) setIsDone(true);
      }, 1100 + question * 1700),
    ]);
    return () => {
      timers.forEach(clearTimeout);
      setTapped(null);
    };
  }, [isOnScreen, isDone, take]);

  const choose = (question: number, choice: number) => {
    setIsDone(true);
    setHasChosen(true);
    take(question, choice);
  };

  const fields = [t.fields.computing, t.fields.business, t.fields.psychology];
  const countries = [t.countries.netherlands, t.countries.germany];
  const questions = [
    { name: t.questions.field, choices: fields },
    { name: t.questions.country, choices: countries },
    { name: t.questions.budget, choices: LIMITS.map((limit) => t.upTo(money(limit).replace("\u00a0", " "))) },
  ];
  const [field, country, budget] = chosen;
  const cost = COSTS[country];
  const limit = LIMITS[budget];
  const fits = cost <= limit;

  return (
    <section className="result" id="example" tabIndex={-1}>
      <div className="in">
        <div>
          <div className="calm">
            <h2>{t.title}</h2>
            <p className="under">{t.subtitle}</p>
          </div>
          <div className="questions">
            {questions.map(({ name, choices }, index) => (
              <Question
                key={index}
                name={name}
                choices={choices}
                chosen={chosen[index]}
                tapped={tapped === index ? END[index] : null}
                onChoose={(choice) => choose(index, choice)}
              />
            ))}
          </div>
        </div>
        <div>
          <div className="out" data-f={field} data-c={country} ref={card}>
            <ExampleScene />
            <div className="facts">
              <h3>{fields[field]}</h3>
              <p className="sub">{t.university}, {countries[country]}</p>
              <ul className="ticks" aria-live={hasChosen ? "polite" : "off"}>
                {[fields[field], countries[country], t.taught].map((text) => <li key={text}><Check aria-hidden="true" />{text}</li>)}
                {fits
                  ? <li><Check aria-hidden="true" />{t.within}</li>
                  : <li className="bad"><CircleAlert aria-hidden="true" />{t.over(money(cost - limit))}</li>}
              </ul>
              <div className="money">
                <p><b className="amount">{money(shown)}</b> {t.perYear}</p>
                <div className="bar" aria-hidden="true">
                  <i className="over" style={{ width: share(cost) }} />
                  <i className="within" style={{ width: share(Math.min(cost, limit)) }} />
                  <span className="limit" style={{ left: share(limit) }} />
                </div>
                <span className="limit-text" style={{ left: `clamp(4.6em, ${share(limit)}, 100% - 4.6em)` }}>{t.limit(money(limit))}</span>
              </div>
            </div>
          </div>
          <p className="invented">{t.invented}</p>
        </div>
      </div>
    </section>
  );
};

export default ExampleSection;
