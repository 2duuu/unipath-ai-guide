/** What the estimate adds up to, what is missing, and the same for each way to live. */
import { useId } from 'react';
import { useCopy, useLanguage } from '@/i18n';
import { costFor, PERIODS, type Period } from '@/lib/costPeriod';
import type { CostId, Housing, Rates, Total } from '@/lib/costs';
import { allUnconvertedText, containsInvented, inOrder, isCovered, isLong, namesOf, periodName, totalText, toPayText } from '@/lib/costText';
import { inputOf, resultOf, usedRates, type Content } from '@/lib/estimate';
import { choosePeriod, loadRates } from '@/lib/estimates';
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

/** Buttons in a row, of which one is on. */
function PeriodChoice({ period }: { period: Period }) {
  const { period: t } = useCopy().costs;
  const name = useId();
  return (
    <fieldset className="cost-period">
      <legend>{t.choose}</legend>
      <div>
        {PERIODS.map((each) => (
          <label key={each}>
            <input type="radio" name={name} checked={each === period} onChange={() => choosePeriod(each)} />
            <span>{t.choices[each]}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function Totals({ content, testData, rates, areRatesKnown, period, isEditable }: {
  content: Content;
  testData: TestData;
  rates: Rates;
  areRatesKnown: boolean;
  period: Period;
  isEditable: boolean;
}) {
  const copy = useCopy();
  const language = useLanguage();
  const { totals: t, period: p, scholarship: s, names } = copy.costs;
  const result = resultOf(content, testData, rates);
  const input = inputOf(content, testData, rates);
  const cost = costFor(period, input);
  const nameOf = namesOf(content, testData, copy, language);
  const missing = inOrder([...result.start.missing, ...result.yearWithTuition.missing]);
  const rentMonths = input.costs.rent.months;
  const isLongRent = content.housing !== 'home' && input.costs.rent.state === 'amount' && rentMonths !== null && rentMonths > content.study_months;
  const unconverted = allUnconvertedText(result, input.costs, copy);
  const text = (total: Total) => totalText(total, copy, content.currency);
  const row = (name: string, value: string) => <div key={name}><dt>{name}</dt> <dd>{value}</dd></div>;
  const converted = usedRates(input);
  const [before, after] = converted.length ? t.converted(copy.format.date(rates[converted[0]].date)).split(t.bank) : [];
  const isPartOnly = [cost.toPay ?? cost.together, cost.living, cost.tuition, result.start].some((total) => !total.complete && total.low !== null);
  const deposits = result.deposits.filter(({ total }) => (total.low ?? 0) > 0 || total.unconverted.length > 0);

  return (
    <section id="cost-totals" className="cost-totals" aria-labelledby="cost-totals-title">
      <div className="cost-top">
        <h2 id="cost-totals-title" tabIndex={-1}>{t.title}</h2>
        <PeriodChoice period={period} />
        <dl className="cost-main">
          <div>
            <dt>{periodName(period, content.years, copy)}</dt>{' '}
            <dd className={isCovered(cost) ? 'covered' : isLong(toPayText(cost, copy, content.currency)) ? 'long' : undefined}>{isCovered(cost) ? p.covered : toPayText(cost, copy, content.currency)}</dd>
            {cost.toPay === null && <dd className="cost-note">{s.apart}</dd>}
            {(period === 'month' || period === 'semester') && <dd className="cost-note">{p.withoutOnce}</dd>}
          </div>
        </dl>
      </div>
      <dl>
        {row(p.living, text(cost.living))}
        {row(p.tuition, text(cost.tuition))}
        {cost.scholarship > 0 && row(s.title, `−${copy.format.money(cost.scholarship, content.currency)}`)}
        {cost.ifDepositsLost && row(t.depositLost, isCovered({ ...cost, toPay: cost.ifDepositsLost }) ? p.coveredShort : text(cost.ifDepositsLost))}
      </dl>
      <dl className="cost-apart">
        {row(t.start, text(result.start))}
        {deposits.map(({ id, total }) => {
          const { refundable } = input.costs[id];
          return (
            <div key={id}>
              <dt>{names[id]}</dt> <dd>{text(total)}</dd>
              <dd className="cost-note">{t.deposit[refundable === null ? 'unknown' : refundable ? 'yes' : 'no']}</dd>
            </div>
          );
        })}
      </dl>
      {containsInvented(content, testData) && <p className="cost-mark cost-invented">{t.invented}</p>}
      {unconverted && <p><strong>{t.notConverted}</strong> {unconverted}.</p>}
      {(unconverted || cost.scholarship === null) && areRatesKnown && (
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

export function CompareHomes({ content, testData, rates, period }: { content: Content; testData: TestData; rates: Rates; period: Period }) {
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
            <tr>{[t.place, periodName(period, content.years, copy), totals.start].map((name) => <th key={name} scope="col">{name}</th>)}</tr>
          </thead>
          <tbody>
            {HOUSINGS.map((housing) => {
              const { start } = resultOf(content, testData, rates, housing);
              const toPay = toPayText(costFor(period, inputOf(content, testData, rates, housing)), copy, content.currency);
              return (
                <tr key={housing} className={housing === content.housing ? 'chosen' : undefined}>
                  <th scope="row">{place.housing[housing]}</th>
                  <td>{toPay}</td>
                  <td>{totalText(start, copy, content.currency)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
