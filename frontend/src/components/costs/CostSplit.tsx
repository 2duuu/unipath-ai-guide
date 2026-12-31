/** What the student pays for: each part of the period, with its share as a number and a bar. */
import { Ring } from '@/components/costs/Ring';
import type { Rates } from '@/lib/costs';
import { useCopy } from '@/i18n';
import { shareText } from '@/lib/costReport';
import { COST_COLORS } from '@/lib/costRing';
import { costFor, type Period } from '@/lib/costPeriod';
import { splitOf } from '@/lib/costSplit';
import { isLong, periodName, totalText, toPayText } from '@/lib/costText';
import { inputOf, type Content } from '@/lib/estimate';
import type { TestData } from '@/services/costs';

export function CostSplit({ content, testData, rates: allRates, period }: { content: Content; testData: TestData; rates: Rates; period: Period }) {
  const copy = useCopy();
  const { split: t, groups, scholarship: s } = copy.costs;
  const input = inputOf(content, testData, allRates);
  const { stay, costs, rates, extras, currency, years } = input;
  const parts = splitOf(stay, costs, rates, extras, currency, period, years);
  const cost = costFor(period, input);
  const { together } = cost;
  const isWide = isLong(totalText(together, copy, currency));
  const name = periodName(period, years, copy);
  return (
    <section className="applications-box cost-result" aria-labelledby="cost-split">
      <h2 id="cost-split">{t.title}</h2>
      {parts.every(({ total }) => total.low === null) ? <p>{t.empty}</p> : (
        <div className="cost-picture">
          <Ring groups={parts}>
            <p>{name}</p>
            <p className={isWide ? 'cost-ring-total long' : 'cost-ring-total'}>{totalText(together, copy, currency)}</p>
          </Ring>
          <div>
            <table className={isWide ? 'cost-split long' : 'cost-split'} aria-labelledby="cost-split">
              <thead>
                <tr>{[t.part, name, t.share].map((name) => <th key={name} scope="col">{name}</th>)}</tr>
              </thead>
              <tbody>
                {parts.map((part) => (
                  <tr key={part.id}>
                    <th scope="row"><span className="cost-dot" style={{ background: COST_COLORS[part.id] }} aria-hidden="true" />{groups[part.id]}</th>
                    <td>{part.total.low !== null && totalText(part.total, copy, currency)}</td>
                    <td>
                      <span className="cost-share">
                        <span className="cost-track" aria-hidden="true"><span style={{ width: `${part.share ?? 0}%`, background: COST_COLORS[part.id] }} /></span>
                        <span>{shareText(part, copy)}</span>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr><th scope="row">{t.together}</th><td>{totalText(together, copy, currency)}</td><td /></tr>
                {cost.scholarship > 0 && (
                  <>
                    <tr><th scope="row">{s.title}</th><td>−{copy.format.money(cost.scholarship, currency)}</td><td /></tr>
                    <tr className="cost-pay"><th scope="row">{t.youPay}</th><td>{toPayText(cost, copy, currency)}</td><td /></tr>
                  </>
                )}
              </tfoot>
            </table>
            <p className="applications-small">{t.withoutDeposit} {!together.complete && t.onlyKnown}</p>
          </div>
        </div>
      )}
    </section>
  );
}
