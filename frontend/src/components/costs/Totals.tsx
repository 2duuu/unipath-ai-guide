/** What the estimate adds up to, what is missing, and the same for each way to live. */
import { useCopy, useLanguage } from '@/i18n';
import { calculate, type Housing, type Result, type Total } from '@/lib/costs';
import { containsInvented, inOrder, namesOf, totalText, unconvertedText } from '@/lib/costText';
import { inputOf, type Content } from '@/lib/estimate';
import type { TestData } from '@/services/costs';

export const resultOf = (content: Content, testData: TestData, housing?: Housing): Result => {
  const { stay, costs, rates, extras } = inputOf(content, testData, housing);
  return calculate(stay, costs, rates, extras);
};

/** Moves to the field that a missing cost needs. */
function goTo(id: string, content: Content) {
  const isTrips = id === 'travel_home' && content.costs.travel_home.state !== 'unknown';
  const field = document.querySelector<HTMLElement>(
    isTrips ? '[data-field=trips]' : `#cost-${id} [data-amount], #cost-${content.housing}-${id} [data-amount]`,
  );
  field?.focus();
}

export function Totals({ content, testData, isEditable }: { content: Content; testData: TestData; isEditable: boolean }) {
  const copy = useCopy();
  const language = useLanguage();
  const { totals: t, names } = copy.costs;
  const result = resultOf(content, testData);
  const nameOf = namesOf(content, testData, copy, language);
  const missing = inOrder([...result.start.missing, ...result.yearWithTuition.missing]);
  const input = inputOf(content, testData);
  const rentMonths = input.costs.rent.months;
  const isLongRent = content.housing !== 'home' && input.costs.rent.state === 'amount' && rentMonths !== null && rentMonths > content.study_months;
  const main: [string, Total][] = [[t.month, result.month], [t.start, result.start], [t.year, result.year]];
  const more: [string, Total][] = [[t.tuition, result.tuition], [t.withTuition, result.yearWithTuition]];
  const unconverted = unconvertedText(result.yearWithTuition, copy) || unconvertedText(result.start, copy);
  const row = ([name, total]: [string, Total]) => <div key={name}><dt>{name}</dt> <dd>{totalText(total, copy)}</dd></div>;
  const deposits = result.deposits.filter(({ total }) => (total.low ?? 0) > 0 || total.unconverted.length > 0);

  return (
    <section id="cost-totals" className="cost-totals" aria-labelledby="cost-totals-title">
      <h2 id="cost-totals-title" tabIndex={-1}>{t.title}</h2>
      <dl className="cost-main">{main.map(row)}</dl>
      <dl>
        {more.map(row)}
        {deposits.map(({ id, total }) => {
          const { refundable } = input.costs[id];
          return (
            <div key={id}>
              <dt>{names[id]}</dt> <dd>{totalText(total, copy)}</dd>
              <dd className="cost-note">{t.deposit[refundable === null ? 'unknown' : refundable ? 'yes' : 'no']}</dd>
            </div>
          );
        })}
        {result.yearIfDepositsLost && row([t.lost, result.yearIfDepositsLost])}
      </dl>
      {containsInvented(content, testData) && <p className="cost-mark cost-invented">{t.invented}</p>}
      {unconverted && <p><strong>{t.notConverted}</strong> {unconverted}. {isEditable && t.typeRate}</p>}
      {missing.length > 0 && (
        <div className="cost-missing">
          <p><strong>{t.missing}</strong></p>
          <ul>
            {missing.map((id) => (
              <li key={id}>
                {isEditable ? <button type="button" className="applications-quiet" onClick={() => goTo(id, content)}>{nameOf(id)}</button> : nameOf(id)}
              </li>
            ))}
          </ul>
        </div>
      )}
      <ul className="cost-notes">
        {isLongRent && <li>{t.moreRent(rentMonths, content.study_months)}</li>}
        {t.notes.map((note) => <li key={note}>{note}</li>)}
      </ul>
    </section>
  );
}

const HOUSINGS: Housing[] = ['campus', 'off_campus', 'home'];

export function CompareHomes({ content, testData }: { content: Content; testData: TestData }) {
  const copy = useCopy();
  const { compare: t, totals, place } = copy.costs;
  return (
    <section className="applications-box" aria-labelledby="cost-compare">
      <h2 id="cost-compare">{t.title}</h2>
      <p className="applications-small">{t.hint}</p>
      <table className="cost-compare" aria-labelledby="cost-compare">
        <thead>
          <tr>{[t.place, totals.month, totals.start, totals.year].map((name) => <th key={name} scope="col">{name}</th>)}</tr>
        </thead>
        <tbody>
          {HOUSINGS.map((housing) => {
            const { month, start, year } = resultOf(content, testData, housing);
            return (
              <tr key={housing} className={housing === content.housing ? 'chosen' : undefined}>
                <th scope="row">{place.housing[housing]}</th>
                {[month, start, year].map((total, index) => <td key={index}>{totalText(total, copy)}</td>)}
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
