/** What students often pay besides rent and tuition in the chosen country. It changes no total by itself. */
import { TriangleAlert } from 'lucide-react';
import { useCopy, useLanguage } from '@/i18n';
import list from '@/lib/countryCosts.json';
import type { Currency, Extra, Frequency } from '@/lib/costs';
import { specialName } from '@/lib/costText';
import { newCost, testUniversityOf, type Content } from '@/lib/estimate';
import type { Country, SavedExtra, TestData } from '@/services/costs';

interface CountryCost {
  id: string;
  /** Null when it is different for everyone, or could not be confirmed. */
  amount: number | null;
  currency: Currency | null;
  frequency: Frequency | null;
  source_url: string | null;
  checked: string | null;
}
const COUNTRY_COSTS = list as Record<Country, CountryCost[]>;

export function OtherCosts({ content, testData, specials, isFull, onAdd }: {
  content: Content;
  testData: TestData;
  /** The special costs of the test university's place. */
  specials: Extra[];
  /** There is no room for another cost. */
  isFull: boolean;
  onAdd: (extra: SavedExtra) => void;
}) {
  const copy = useCopy();
  const language = useLanguage();
  const { costs: t, format } = copy;
  const { country } = content;
  if (testUniversityOf(content, testData) && !specials.length) return null;
  const add = (name: string, extra: SavedExtra) => (content.extras.some(({ from }) => from === extra.from)
    ? <p className="cost-added">{t.country.added}</p>
    : (
      <button type="button" className="applications-button" aria-label={copy.applications.named(t.country.add, name)} disabled={isFull} onClick={() => onAdd(extra)}>
        {t.country.add}
      </button>
    ));
  const price = (amount: string, frequency: Frequency) => <p className="cost-price">{t.country.amount(amount, t.fields.frequencies[frequency])}</p>;

  return (
    <section className="cost-expect" aria-labelledby="cost-expect">
      <h2 id="cost-expect"><TriangleAlert aria-hidden="true" />{t.country.expect}</h2>
      {specials.length > 0 ? (
        <>
          <p>{t.country.placeAlsoPays}</p>
          <ul>
            {specials.map((special) => {
              const name = specialName(special, testData, language);
              const { state, low, currency, frequency } = special.cost;
              return (
                <li key={special.id}>
                  <div>
                    <h3>{name}</h3>
                    <p className="cost-mark cost-invented">{t.invented}</p>
                  </div>
                  {state === 'amount' && price(format.price(low, currency), frequency)}
                  {add(name, { name: '', from: special.id, cost: newCost(frequency, 'record') })}
                </li>
              );
            })}
          </ul>
        </>
      ) : !country ? <p>{t.country.chooseFirst}</p> : (
        <>
          <p>{t.country.alsoPay(t.countries[country])}</p>
          <ul>
            {COUNTRY_COSTS[country].map(({ id, amount, currency, frequency, source_url: source, checked }) => {
              const name = t.country.names[id as keyof typeof t.country.names];
              return (
                <li key={id}>
                  <div>
                    <h3>{name}</h3>
                    <p>{t.country.notes[id as keyof typeof t.country.notes]}</p>
                    {source && (
                      <p className="applications-small">
                        <a href={source} target="_blank" rel="noopener noreferrer">{t.country.source}</a>, {t.country.checked(format.date(checked))}
                      </p>
                    )}
                  </div>
                  {amount !== null && (
                    <>
                      {price(format.price(amount, currency), frequency)}
                      {add(name, { name, from: `${country}/${id}`, cost: { ...newCost(frequency, 'amount'), amount, currency } })}
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}
