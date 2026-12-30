/** What the student pays for: each part of the year, with its share as a number and a bar. */
import { useCopy } from '@/i18n';
import { shareText } from '@/lib/costReport';
import { splitOf } from '@/lib/costSplit';
import { totalText } from '@/lib/costText';
import { inputOf, resultOf, type Content } from '@/lib/estimate';
import type { TestData } from '@/services/costs';

export function CostSplit({ content, testData }: { content: Content; testData: TestData }) {
  const copy = useCopy();
  const { split: t, groups } = copy.costs;
  const { stay, costs, rates, extras } = inputOf(content, testData);
  const parts = splitOf(stay, costs, rates, extras);
  const { yearWithTuition: year } = resultOf(content, testData);
  return (
    <section className="applications-box" aria-labelledby="cost-split">
      <h2 id="cost-split">{t.title}</h2>
      {parts.every(({ total }) => total.low === null) ? <p>{t.empty}</p> : (
        <>
          <table className="cost-split" aria-labelledby="cost-split">
            <thead>
              <tr>{[t.part, t.inYear, t.share].map((name) => <th key={name} scope="col">{name}</th>)}</tr>
            </thead>
            <tbody>
              {parts.map((part) => (
                <tr key={part.id}>
                  <th scope="row">{groups[part.id]}</th>
                  <td>{part.total.low !== null && totalText(part.total, copy)}</td>
                  <td>
                    <span className="cost-share">
                      <span className="cost-track" aria-hidden="true"><span style={{ width: `${part.share ?? 0}%` }} /></span>
                      <span>{shareText(part, copy)}</span>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr><th scope="row">{t.together}</th><td>{totalText(year, copy)}</td><td /></tr>
            </tfoot>
          </table>
          <p className="applications-small">{t.withoutDeposit} {!year.complete && t.onlyKnown}</p>
        </>
      )}
    </section>
  );
}
