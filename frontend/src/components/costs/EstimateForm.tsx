/** The form of an estimate. It keeps nothing itself: every change goes to the estimates, which save it. */
import { type CSSProperties, type ReactNode, useEffect, useId, useRef } from 'react';
import { Bus, GraduationCap, Home, Utensils, Wallet, type LucideIcon } from 'lucide-react';
import { Field, isDate, NAME_LENGTH } from '@/components/applications/Forms';
import { CostFields, type Typed } from '@/components/costs/CostFields';
import { inField, ownDay, rateFrom, wholeFrom } from '@/components/costs/numbers';
import { OtherCosts } from '@/components/costs/OtherCosts';
import { useCopy, useLanguage } from '@/i18n';
import { costsFrom } from '@/lib/costRecords';
import { COST_GROUPS, FREQUENCIES, NOT_AT_HOME, type CostId, type Currency, type Frequency, type Housing } from '@/lib/costs';
import { COST_COLORS } from '@/lib/costRing';
import { splitOf } from '@/lib/costSplit';
import { extraName, totalText } from '@/lib/costText';
import {
  currenciesIn, extraCost, extraId, inputOf, newCost, savedCost, specialsOf, testUniversityOf, withCost, withTestUniversity, type Content,
} from '@/lib/estimate';
import { writeEstimate, type EstimateState } from '@/lib/estimates';
import { COUNTRIES, type Country, type SavedExtra, type TestData } from '@/services/costs';

const ICONS: Record<keyof typeof COST_GROUPS, LucideIcon> = { home: Home, food: Utensils, transport: Bus, university: GraduationCap, other: Wallet };
const HOUSINGS: Housing[] = ['campus', 'off_campus', 'home'];
const EVERY_FREQUENCY: Frequency[] = ['month', 'semester', 'year', 'once', 'trip'];
const MAX_EXTRAS = 20;
/** A control character would be refused by the server. Spaces stay while the student types. */
const typedText = (text: string) => text.replace(/\p{Cc}/gu, ' ');
const capital = (text: string) => text[0].toUpperCase() + text.slice(1);

function Section({ icon: Icon, title, color, total, children }: {
  icon?: LucideIcon;
  title: string;
  /** The same as in the ring. */
  color?: string;
  /** What the group costs in the year. */
  total?: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section className="cost-section" aria-labelledby={id} style={color ? { '--group': color } as CSSProperties : undefined}>
      <div className="cost-section-head">
        <h2 id={id}>{Icon && <Icon aria-hidden="true" />}{title}</h2>
        {total && <p className="cost-subtotal">{total}</p>}
      </div>
      {children}
    </section>
  );
}

export function EstimateForm({ estimate, testData }: { estimate: EstimateState; testData: TestData }) {
  const copy = useCopy();
  const language = useLanguage();
  const { costs: t } = copy;
  const { id, content, typed } = estimate;
  const ref = useRef<HTMLFormElement>(null);
  /** The place of an extra that was just added, which gets the focus. */
  const added = useRef<number | null>(null);
  const housingName = useId();

  const set = (change: Partial<Content>, retyped: Typed = {}) => writeEstimate(id, { ...content, ...change }, (before) => ({ ...before, ...retyped }));
  const university = testUniversityOf(content, testData);
  const records = university && costsFrom(university, testData.records, content.housing);
  const specials = specialsOf(content, testData);
  const input = inputOf(content, testData);
  const isAtHome = content.housing === 'home';
  const split = splitOf(input.stay, input.costs, input.rates, input.extras);
  const subtotal = (group: string) => {
    const total = split.find(({ id: each }) => each === group)?.total;
    return total && total.low !== null ? t.country.amount(totalText(total, copy), t.fields.frequencies.year) : undefined;
  };

  useEffect(() => {
    if (added.current === null) return;
    ref.current?.querySelector<HTMLElement>(`#cost-${extraId(added.current)} input[data-name]`)?.focus();
    added.current = null;
  }, [content.extras.length]);

  /** A whole number that is always there, so a wrong one leaves the last one. */
  const whole = (key: 'study_months' | 'semesters' | 'trips', label: string, min: number, max: number) => {
    const text = typed[key] ?? inField(content[key]);
    const isOptional = key === 'trips';
    const value = wholeFrom(text, min, max);
    return (
      <Field label={label} error={value === 'wrong' || (value === null && !isOptional) ? t.errors.whole(min, max) : undefined}>
        {(props) => (
          <input
            {...props} type="text" inputMode="numeric" autoComplete="off" maxLength={5} value={text} data-field={key}
            onChange={(event) => {
              const next = wholeFrom(event.target.value, min, max);
              set(typeof next === 'number' ? { [key]: next } : isOptional ? { [key]: null } : {}, { [key]: event.target.value });
            }}
          />
        )}
      </Field>
    );
  };
  const name = (key: 'university' | 'program', label: string) => (
    <Field label={label}>
      {(props) => (
        <input {...props} type="text" autoComplete="off" maxLength={NAME_LENGTH} value={content[key]} onChange={(event) => set({ [key]: typedText(event.target.value) })} />
      )}
    </Field>
  );

  const cost = (costId: CostId) => {
    const saved = savedCost(content, costId, content.housing);
    if (!saved || (isAtHome && NOT_AT_HOME.includes(costId))) return null;
    // The amounts of each way to live are other ones.
    const fieldId = content.homes[content.housing][costId as 'rent'] ? `${content.housing}-${costId}` : costId;
    return (
      <CostFields
        key={fieldId}
        id={fieldId}
        name={t.names[costId]}
        cost={saved}
        record={saved.state === 'record' ? records?.[costId] : undefined}
        frequencies={FREQUENCIES[costId]}
        studyMonths={content.study_months}
        hasMonths={costId === 'rent' || costId === 'food'}
        isDeposit={costId === 'deposit' || costId === 'university_deposit'}
        isTest={university !== undefined}
        typed={typed}
        hint={costId === 'service_fees' ? (university ? undefined : t.fields.includedInFee) : t.fields.hints[costId as keyof typeof t.fields.hints]}
        onChange={(next, retyped = {}) => writeEstimate(id, withCost(content, costId, next), (before) => ({ ...before, ...retyped }))}
      />
    );
  };

  const setExtra = (index: number, change: Partial<SavedExtra>, retyped: Typed = {}) =>
    set({ extras: content.extras.map((extra, place) => (place === index ? { ...extra, ...change } : extra)) }, retyped);
  const addExtra = (extra: SavedExtra) => set({ extras: [...content.extras, extra] });
  const removeExtra = (index: number) => {
    writeEstimate(id, { ...content, extras: content.extras.filter((_, place) => place !== index) }, (before) => Object.fromEntries(
      // The later ones move up by one place, with what was typed into them.
      Object.entries(before).flatMap(([key, text]) => {
        const [, place, field] = /^extra-(\d+)\/(.*)$/.exec(key) ?? [];
        if (place === undefined || Number(place) < index) return [[key, text]];
        return Number(place) === index ? [] : [[`${extraId(Number(place) - 1)}/${field}`, text]];
      }),
    ));
    ref.current?.querySelector<HTMLElement>('[data-add]')?.focus();
  };

  const rate = (currency: Currency) => {
    const known = content.rates[currency];
    const [rateKey, dateKey] = [`rate-${currency}`, `rate-date-${currency}`];
    const text = typed[rateKey] ?? inField(known?.per_euro ?? null);
    const date = typed[dateKey] ?? known?.date ?? ownDay();
    const write = (nextText: string, nextDate: string) => {
      const perEuro = rateFrom(nextText);
      const { [currency]: _, ...others } = content.rates;
      set(
        { rates: typeof perEuro === 'number' && isDate(nextDate) ? { ...others, [currency]: { per_euro: perEuro, date: nextDate } } : others },
        { [rateKey]: nextText, [dateKey]: nextDate },
      );
    };
    return (
      <div key={currency} className="cost-fields">
        <Field label={t.rates.rate(currency)} error={rateFrom(text) === 'wrong' ? t.errors.rate : undefined}>
          {(props) => <input {...props} type="text" inputMode="decimal" autoComplete="off" maxLength={20} value={text} onChange={(event) => write(event.target.value, date)} />}
        </Field>
        <Field label={t.rates.date} error={isDate(date) ? undefined : t.errors.date}>
          {(props) => <input {...props} type="date" value={date} onChange={(event) => write(text, event.target.value)} />}
        </Field>
      </div>
    );
  };
  const currencies = currenciesIn(input);
  const isFull = content.extras.length >= MAX_EXTRAS;

  return (
    <form ref={ref} className="cost-form" noValidate onSubmit={(event) => event.preventDefault()}>
      <Section title={t.place.title}>
        <div className="cost-fields">
          {name('program', t.place.program)}
          {name('university', t.place.university)}
          {!university && (
            <Field label={t.place.country}>
              {(props) => (
                <select {...props} value={content.country ?? ''} onChange={(event) => set({ country: (event.target.value || null) as Country | null })}>
                  <option value="">{t.place.chooseCountry}</option>
                  {COUNTRIES.map((country) => <option key={country} value={country}>{capital(t.countries[country])}</option>)}
                </select>
              )}
            </Field>
          )}
        </div>
        {testData.universities.length > 0 && (
          <Field label={t.place.fillIn} hint={t.place.fillInHint}>
            {(props) => (
              <select
                {...props}
                value={university?.id ?? ''}
                onChange={(event) => writeEstimate(
                  id, withTestUniversity(content, testData.universities.find((each) => each.id === event.target.value) ?? null),
                  // What was typed over the old amounts is out of date. Without a test university the student's own fields stay.
                  (before) => (event.target.value ? Object.fromEntries(Object.entries(before).filter(([key]) => /^(rate|extra)-/.test(key))) : {}),
                )}
              >
                <option value="">{t.place.none}</option>
                {testData.universities.map((each) => <option key={each.id} value={each.id}>{language === 'ro' ? each.name_ro : each.name_en}</option>)}
              </select>
            )}
          </Field>
        )}
        <fieldset className="cost-housing">
          <legend>{t.place.where}</legend>
          {HOUSINGS.map((housing) => (
            <label key={housing}>
              <input type="radio" name={housingName} checked={content.housing === housing} onChange={() => set({ housing })} />
              <span>{t.place.housing[housing]}</span>
            </label>
          ))}
        </fieldset>
        <div className="cost-fields">
          {whole('study_months', t.place.studyMonths, 1, 12)}
          {whole('semesters', t.place.semesters, 1, 4)}
          {(!isAtHome || content.extras.some(({ cost }) => cost.frequency === 'trip')) && whole('trips', t.place.trips, 0, 50)}
        </div>
      </Section>

      <OtherCosts content={content} testData={testData} specials={specials} isFull={isFull} onAdd={addExtra} />

      <div className="cost-sheet">
        {(Object.keys(COST_GROUPS) as (keyof typeof COST_GROUPS)[]).filter((group) => !(isAtHome && group === 'home')).map((group) => (
          <Section key={group} icon={ICONS[group]} title={t.groups[group]} color={COST_COLORS[group]} total={subtotal(group)}>
            {COST_GROUPS[group].map(cost)}
            {group === 'other' && (
              <div className="cost-extras">
                <h3>{t.extras.title}</h3>
                <p className="applications-small">{t.extras.hint}</p>
                {content.extras.map((extra, index) => {
                  const isRecord = extra.cost.state === 'record';
                  const record = isRecord ? extraCost(extra, specials) : undefined;
                  if (isRecord && !record) return null;
                  const label = extraName(extra, index, testData, copy, language);
                  return (
                    <CostFields
                      key={index}
                      id={extraId(index)}
                      name={label}
                      cost={extra.cost}
                      record={record}
                      frequencies={EVERY_FREQUENCY}
                      studyMonths={content.study_months}
                      isTest={university !== undefined}
                      typed={typed}
                      // Once it is the student's own, it has to keep its name without the test data.
                      onChange={(next, retyped) => setExtra(index, { cost: next, ...(isRecord ? { name: label } : {}) }, retyped)}
                      before={(
                        <div className="cost-own">
                          {!isRecord && (
                            <Field label={t.extras.name}>
                              {(props) => (
                                <input {...props} data-name type="text" autoComplete="off" maxLength={120} value={extra.name} onChange={(event) => setExtra(index, { name: typedText(event.target.value) })} />
                              )}
                            </Field>
                          )}
                          <button type="button" className="applications-quiet" aria-label={copy.applications.named(t.extras.remove, label)} onClick={() => removeExtra(index)}>{t.extras.remove}</button>
                        </div>
                      )}
                    />
                  );
                })}
                <button
                  type="button" className="applications-button" data-add disabled={isFull}
                  onClick={() => {
                    added.current = content.extras.length;
                    addExtra({ name: '', from: null, cost: newCost('month') });
                  }}
                >
                  {t.extras.add}
                </button>
                {isFull && <p className="applications-small">{t.extras.full}</p>}
              </div>
            )}
          </Section>
        ))}
      </div>

      {currencies.length > 0 && (
        <Section title={t.rates.title}>
          <p className="applications-small">
            {t.rates.hint} <a href="https://www.ecb.europa.eu/stats/eurofxref/index.en.html" target="_blank" rel="noopener noreferrer">{t.rates.bank}</a>.
          </p>
          {currencies.map(rate)}
        </Section>
      )}
    </form>
  );
}
