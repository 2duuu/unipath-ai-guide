/** What to look at again, found by fixed rules. It never stops the student. Contract: "Checks without AI" in docs/decisions/0033-motivation-letter.md */
import { CircleCheck, Eye } from 'lucide-react';
import { useCopy } from '@/i18n';

export function LookAgain({ items, nothing, note }: {
  /** `onOpen` is null for what is about the whole letter. */
  items: { text: string; onOpen: (() => void) | null }[];
  /** Said when there are none. */
  nothing: string;
  note?: string;
}) {
  const { checks: t } = useCopy().training.letter;
  return (
    <section className="training-points" aria-labelledby="letter-checks">
      <h3 id="letter-checks">{t.title}</h3>
      <ul>
        {items.map(({ text, onOpen }, index) => (
          <li key={index} className={onOpen ? undefined : 'letter-whole'}>
            {onOpen
              ? <button type="button" onClick={onOpen}><Eye aria-hidden="true" /><span>{text}</span></button>
              : <><Eye aria-hidden="true" /><span>{text}</span></>}
          </li>
        ))}
        {!items.length && <li className="good"><CircleCheck aria-hidden="true" /><span>{nothing}</span></li>}
      </ul>
      {note && <p className="applications-small">{note}</p>}
    </section>
  );
}
