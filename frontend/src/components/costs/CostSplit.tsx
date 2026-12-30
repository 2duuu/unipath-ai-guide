/** What the student pays for: each part of the year, with its share as a number and a bar. */
import { Ring } from '@/components/costs/Ring';
import type { Rates } from '@/lib/costs';
import { useCopy } from '@/i18n';
import { shareText } from '@/lib/costReport';
import { COST_COLORS } from '@/lib/costRing';
import { splitOf } from '@/lib/costSplit';
import { totalText } from '@/lib/costText';
import { inputOf, resultOf, type Content } from '@/lib/estimate';
import type { TestData } from '@/services/costs';

export function CostSplit({ content, testData, rates: allRates }: { content: Content; testData: TestData; rates: Rates }) {
  const copy = useCopy();
  const { split: t, groups } = copy.costs;
  const { stay, costs, rates, extras, currency } = inputOf(content, testData, allRates);
  const parts = splitOf(stay, costs, rates, extras, currency);
  const { yearWithTuition: year } = resultOf(content, testData, allRates);
  return (
    <section className="applications-box cost-result" aria-labelledby="cost-split">
      <h2 id="cost-split">{t.title}</h2>
      {parts.every(({ total }) => total.low === null) ? <p>{t.empty}</p> : (
        <div className="cost-picture">
          <Ring groups={parts}>
            <p>{t.inYear}</p>
            <p className="cost-ring-total">{totalText(year, copy, currency)}</p>
          </Ring>
          <div>
            <table className="cost-split" aria-labelledby="cost-split">
              <thead>
                <tr>{[t.part, t.inYear, t.share].map((name) => <th key={name} scope="col">{name}</th>)}</tr>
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
                <tr><th scope="row">{t.together}</th><td>{totalText(year, copy, currency)}</td><td /></tr>
              </tfoot>
            </table>
            <p className="applications-small">{t.withoutDeposit} {!year.complete && t.onlyKnown}</p>
          </div>
        </div>
      )}
    </section>
  );
}
