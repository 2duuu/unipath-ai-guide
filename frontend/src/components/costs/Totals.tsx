/** What the estimate adds up to, what is missing, and the same for each way to live. */
import { useCopy, useLanguage } from '@/i18n';
import type { CostId, Housing, Rates, Total } from '@/lib/costs';
import { allUnconvertedText, containsInvented, inOrder, namesOf, totalText } from '@/lib/costText';
import { inputOf, resultOf, usedRates, type Content } from '@/lib/estimate';
import { loadRates } from '@/lib/estimates';
import type { TestData } from '@/services/costs';

type Input = ReturnType<typeof inputOf>;

/** Moves to the field that a missing cost needs. */
function goTo(id: string, content: Content, { costs, extras }: Input) {
  // A known price is only missing when the number of trips is.
  const isTrips = (costs[id as CostId] ?? extras.find((extra) => extra.id === id)?.cost)?.state === 'amount';
  const field = document.querySelector<HTMLElement>(
    isTrips ? '[data-field=trips]' : `#cost-${id} [data-amount], #cost-${content.housing}-${id} [data-amount]`,
  );
  field?.focus();
}

export function Totals({ content, testData, rates, areRatesKnown, isEditable }: {
  content: Content;
  testData: TestData;
  rates: Rates;
  areRatesKnown: boolean;
  isEditable: boolean;
}) {
  const copy = useCopy();
  const language = useLanguage();
  const { totals: t, names } = copy.costs;
  const result = resultOf(content, testData, rates);
  const nameOf = namesOf(content, testData, copy, language);
  const missing = inOrder([...result.start.missing, ...result.yearWithTuition.missing]);
  const input = inputOf(content, testData, rates);
  const rentMonths = input.costs.rent.months;
  const isLongRent = content.housing !== 'home' && input.costs.rent.state === 'amount' && rentMonths !== null && rentMonths > content.study_months;
  const main: [string, Total][] = [[t.month, result.month], [t.start, result.start], [t.year, result.year]];
  const more: [string, Total][] = [[t.tuition, result.tuition], [t.withTuition, result.yearWithTuition]];
  const unconverted = allUnconvertedText(result, input.costs, copy);
  const row = ([name, total]: [string, Total]) => <div key={name}><dt>{name}</dt> <dd>{totalText(total, copy, content.currency)}</dd></div>;
  const converted = usedRates(input);
  const [before, after] = converted.length ? t.converted(copy.format.date(rates[converted[0]].date)).split(t.bank) : [];
  const isPartOnly = [...main, ...more].some(([, total]) => !total.complete && total.low !== null);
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
              <dt>{names[id]}</dt> <dd>{totalText(total, copy, content.currency)}</dd>
              <dd className="cost-note">{t.deposit[refundable === null ? 'unknown' : refundable ? 'yes' : 'no']}</dd>
            </div>
          );
        })}
        {result.yearIfDepositsLost && row([t.lost, result.yearIfDepositsLost])}
      </dl>
      {containsInvented(content, testData) && <p className="cost-mark cost-invented">{t.invented}</p>}
      {unconverted && <p><strong>{t.notConverted}</strong> {unconverted}.</p>}
      {unconverted && areRatesKnown && (
        <p className="cost-rates">
          {t.ratesFailed} <button type="button" className="applications-quiet" onClick={() => void loadRates()}>{copy.common.tryAgain}</button>
        </p>
      )}
      {converted.length > 0 && (
        <p className="cost-rates">
          {before}<a href="https://www.ecb.europa.eu/stats/eurofxref/index.en.html" target="_blank" rel="noopener noreferrer">{t.bank}</a>{after}
        </p>
      )}
      {isPartOnly && <p className="cost-rates">{t.means}</p>}
      {missing.length > 0 && (
        <div className="cost-missing">
          <p><strong>{t.missing}</strong></p>
          <ul>
            {missing.map((id) => (
              <li key={id}>
                {isEditable ? <button type="button" className="applications-quiet" onClick={() => goTo(id, content, input)}>{nameOf(id)}</button> : nameOf(id)}
              </li>
            ))}
          </ul>
        </div>
      )}
      <details className="cost-how">
        <summary>{t.how}</summary>
        <ul>{t.howLines.map((line) => <li key={line}>{line}</li>)}</ul>
      </details>
      <ul className="cost-notes">
        {isLongRent && <li>{t.moreRent(rentMonths, content.study_months)}</li>}
        {t.notes.map((note) => <li key={note}>{note}</li>)}
      </ul>
    </section>
  );
}

const HOUSINGS: Housing[] = ['campus', 'off_campus', 'home'];

export function CompareHomes({ content, testData, rates }: { content: Content; testData: TestData; rates: Rates }) {
  const copy = useCopy();
  const { compare: t, totals, place } = copy.costs;
  return (
    <section className="applications-box cost-result" aria-labelledby="cost-compare">
      <h2 id="cost-compare">{t.title}</h2>
      <p className="applications-small">{t.hint}</p>
      {/* Very large amounts can be wider than a phone: then the table scrolls, not the page. */}
      <div className="cost-wide" role="group" aria-labelledby="cost-compare" tabIndex={0}>
        <table className="cost-compare" aria-labelledby="cost-compare">
          <thead>
            <tr>{[t.place, totals.month, totals.start, totals.year].map((name) => <th key={name} scope="col">{name}</th>)}</tr>
          </thead>
          <tbody>
            {HOUSINGS.map((housing) => {
              const { month, start, year } = resultOf(content, testData, rates, housing);
              return (
                <tr key={housing} className={housing === content.housing ? 'chosen' : undefined}>
                  <th scope="row">{place.housing[housing]}</th>
                  {[month, start, year].map((total, index) => <td key={index}>{totalText(total, copy, content.currency)}</td>)}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
