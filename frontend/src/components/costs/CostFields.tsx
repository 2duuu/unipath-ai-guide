/** One cost: its amount, how often it is paid, and whether it is paid at all. Contract: "Page" in docs/decisions/0036-cost-calculator.md */
import { useId, type ReactNode } from 'react';
import { Field } from '@/components/applications/Forms';
import { amountFrom, inField, wholeFrom } from '@/components/costs/numbers';
import { useCopy } from '@/i18n';
import { rangeText } from '@/lib/costText';
import { CURRENCIES, type Cost, type Currency, type Frequency } from '@/lib/costs';
import type { SavedCost } from '@/services/costs';

export type Typed = Record<string, string>;

export function CostFields({ id, name, cost, record, frequencies, studyMonths, hasMonths, isDeposit, isTest, typed, onChange, before, hint }: {
  /** Of the group, and the start of the names of its fields in `typed`. */
  id: string;
  name: string;
  cost: SavedCost;
  /** What the test university has, if the cost comes from there. */
  record?: Cost;
  frequencies: readonly Frequency[];
  studyMonths: number;
  hasMonths?: boolean;
  isDeposit?: boolean;
  /** Whether invented and own amounts can be next to each other. */
  isTest: boolean;
  typed: Typed;
  onChange: (cost: SavedCost, typed?: Typed) => void;
  before?: ReactNode;
  hint?: string;
}) {
  const copy = useCopy();
  const { fields: t, errors, invented, addedByYou } = copy.costs;
  const nameId = useId();
  const keys = { amount: `${id}/amount`, months: `${id}/months` };
  const isRange = record !== undefined && record.state === 'amount' && record.low !== record.high;
  /** The cost as the student sees it, which is where a change starts. */
  const shown: SavedCost = !record ? (cost.state === 'record' ? { ...cost, state: 'unknown' } : cost) : {
    state: record.state, amount: record.state === 'amount' && !isRange ? record.low : null,
    currency: record.currency, frequency: record.frequency, months: record.months, refundable: record.refundable,
  };
  const change = (values: Partial<SavedCost>, retyped?: Typed) => {
    const next = { ...shown, ...values };
    onChange(next.state === 'amount' && next.amount === null ? { ...next, state: 'unknown' } : next, retyped);
  };
  const withAmount = (text: string) => {
    const value = amountFrom(text);
    change(typeof value === 'number' ? { state: 'amount', amount: value } : { state: 'unknown', amount: null }, { [keys.amount]: text });
  };

  const amountText = typed[keys.amount] ?? inField(shown.amount);
  const monthsText = typed[keys.months] ?? inField(shown.months);
  const isPaid = shown.state !== 'not_paid';
  const isInvented = record !== undefined && record.state !== 'unknown';
  const isOwn = isTest && !isInvented && shown.state !== 'unknown';
  return (
    <div role="group" id={`cost-${id}`} className={`cost${isPaid ? '' : ' cost-off'}`} aria-labelledby={nameId}>
      <div className="cost-head">
        <p id={nameId} className="cost-name">{name}</p>
        {isInvented && <p className="cost-mark cost-invented">{invented}</p>}
        {isOwn && <p className="cost-mark">{addedByYou}</p>}
        <label className="cost-check">
          <input
            type="checkbox"
            checked={!isPaid}
            onChange={(event) => (event.target.checked
              ? change({ state: 'not_paid', amount: null }, { [keys.amount]: amountText }) : withAmount(amountText))}
          />
          <span>{t.notPaid}</span>
        </label>
      </div>
      {(before || isPaid) && (
        <div className="cost-fields">
          {before}
          {isPaid && (
            <>
              <Field
                label={t.amount}
                hint={isRange ? t.replaceRange(rangeText(record, copy, record.currency)) : undefined}
                error={amountFrom(amountText) === 'wrong' ? errors.amount : undefined}
              >
                {(props) => (
                  <input {...props} data-amount type="text" inputMode="decimal" autoComplete="off" maxLength={20} value={amountText} onChange={(event) => withAmount(event.target.value)} />
                )}
              </Field>
              <Field label={t.currency}>
                {(props) => (
                  <select {...props} data-currency disabled={isRange} value={shown.currency} onChange={(event) => change({ currency: event.target.value as Currency })}>
                    {CURRENCIES.map((currency) => <option key={currency}>{currency}</option>)}
                  </select>
                )}
              </Field>
              {frequencies.length > 1 ? (
                <Field label={t.howOften}>
                  {(props) => (
                    <select {...props} data-often disabled={isRange} value={shown.frequency} onChange={(event) => change({ frequency: event.target.value as Frequency })}>
                      {frequencies.map((frequency) => <option key={frequency} value={frequency}>{t.frequencies[frequency]}</option>)}
                    </select>
                  )}
                </Field>
              ) : <p className="cost-often">{t.frequencies[frequencies[0]]}</p>}
              {hasMonths && (
                <Field label={t.months} error={wholeFrom(monthsText, 1, 12) === 'wrong' ? errors.whole(1, 12) : undefined}>
                  {(props) => (
                    <input
                      {...props} data-beside type="text" inputMode="numeric" autoComplete="off" maxLength={5} disabled={isRange} value={monthsText}
                      placeholder={String(studyMonths)} title={t.monthsHint(studyMonths)}
                      onChange={(event) => {
                        const value = wholeFrom(event.target.value, 1, 12);
                        change({ months: typeof value === 'number' ? value : null }, { [keys.months]: event.target.value });
                      }}
                    />
                  )}
                </Field>
              )}
              {isDeposit && (
                <Field label={t.back}>
                  {(props) => (
                    <select
                      {...props} data-beside disabled={isRange} value={String(shown.refundable)}
                      onChange={(event) => change({ refundable: event.target.value === 'null' ? null : event.target.value === 'true' })}
                    >
                      <option value="null">{t.unknown}</option>
                      <option value="true">{t.yes}</option>
                      <option value="false">{t.no}</option>
                    </select>
                  )}
                </Field>
              )}
            </>
          )}
        </div>
      )}
      {hint && <p className="applications-small cost-hint">{hint}</p>}
    </div>
  );
}
