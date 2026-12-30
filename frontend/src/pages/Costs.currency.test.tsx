/**
 * The currency of the totals and the exchange rates on the page "Cost calculator" (docs/decisions/0036-cost-calculator.md, "Currencies").
 * Everything is real except HTTP and the clock. The rates are invented: 5 lei and 10 kronor for a euro. The files: Costs.files.test.tsx.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { waitFor, within } from "@testing-library/react";
import { LANGUAGES, type Language } from "@/test/comparisonFixtures";
import { hold, resetClock } from "@/test/applications";
import { server, textOf } from "@/test/quizResults";
import { main, page, seconds } from "@/test/training";
import {
  COST_TEXT, EXAMPLE, RATES, atLeast, choose, compared, content, cost, costAccount, costGroup, enter, expectTotals, field, inLei, money, notPaid, openNew, openSaved,
  optionsOf, paid, press, queryField, savedContent, showCost, signedIn, startClock, totalRegion, withCosts,
} from "@/test/costs";

beforeEach(() => {
  startClock();
  signedIn();
});
afterEach(resetClock);

const own = COST_TEXT.en;
const CURRENCIES = ["EUR", "RON", "GBP", "CHF", "SEK", "DKK", "NOK", "PLN", "CZK", "HUF", "ISK"];
const total = (language: Language = "en") => textOf(totalRegion(language));
/** The sentence about the rates up to its day. */
const converted = (language: Language) => COST_TEXT[language].converted.split("{day}")[0].trim();
const tryAgain = (language: Language = "en") => page().queryAllByRole("button", { name: COST_TEXT[language].tryAgain });
const asked = () => server.requests(RATES, "GET").length;
const IN_KRONOR = withCosts({ rent: paid("month", 300), food: paid("month", 500, { currency: "SEK" }) });

describe.each(LANGUAGES)("the currency of the totals in %s", (language) => {
  const text = COST_TEXT[language];

  it("is a choice of 11 with the euro first, and no rate is typed", async () => {
    await openNew(language);
    expect(field(text.totalsIn).value).toBe("EUR");
    const options = optionsOf(text.totalsIn);
    expect(options[0]).toBe("EUR");
    expect([...options].sort()).toEqual([...CURRENCIES].sort());
    expect(textOf(main())).toContain(text.totalsInHint);
    enter(language, "personal", "500");
    choose(text.currency, "SEK", costGroup(text.costs.personal));
    await expectTotals(language, { month: atLeast(language, 50) });
    expect(queryField("1 EUR = ? SEK")).toBeNull();
    expect(main().querySelector("input[type=date]")).toBeNull();
    expect(textOf(main()), "nor does an explanation say so").not.toMatch(/you typed|type the exchange rate|scris de tine/i);
  });

  it("changes every total on the page, and is saved", async () => {
    await openSaved(EXAMPLE, language);
    choose(text.totalsIn, "RON");
    const lei = (amount: number) => atLeast(language, amount, "RON");
    await expectTotals(language, { month: lei(4250), start: lei(9250), year: lei(42_500), degree: lei(127_500), lost: lei(47_500) });
    expect(total(language).split(text.costs.deposit)[1]).toContain(inLei(language, 5000));
    expect(compared(language, "campus")).toEqual([lei(4250), lei(9250)]);
    const [, home] = within(page().getByRole("table", { name: text.split.title })).getAllByRole("row").map(textOf);
    expect(home).toContain(inLei(language, 3250));
    expect(home).toMatch(/76\s?%/);
    for (const region of [totalRegion(language), page().getByRole("table", { name: text.split.title })]) expect(textOf(region)).not.toContain("€");
    expect(field(text.amount, costGroup(text.costs.rent)), "a cost stays as it was typed").toHaveValue("650");
    expect(field(text.currency, costGroup(text.costs.rent)).value).toBe("EUR");
    await seconds(2.5);
    await waitFor(() => expect(savedContent()).toEqual({ ...EXAMPLE, currency: "RON" }));
  });

  it("says with which rates an amount was converted, and only then", async () => {
    await openSaved(withCosts({ rent: paid("month", 300) }), language);
    await expectTotals(language, { month: atLeast(language, 300) });
    expect(textOf(main())).not.toContain(converted(language));
    enter(language, "food", "500");
    choose(text.currency, "SEK", costGroup(text.costs.food));
    await expectTotals(language, { month: atLeast(language, 350) });
    expect(total(language).split(converted(language))[1]).toMatch(/^\s*8 \S+ 2027/);
    expect(within(totalRegion(language)).getAllByRole<HTMLAnchorElement>("link").some(({ href }) => href.startsWith("https://www.ecb.europa.eu/"))).toBe(true);
    for (const absent of [text.notConverted, text.ratesFailed]) expect(total(language)).not.toContain(absent);
    // A cost that is not paid is not converted.
    notPaid(language, "food");
    await waitFor(() => expect(total(language)).not.toContain(converted(language)));
  });

  it("says that the rates could not be loaded, and tries again", async () => {
    costAccount.ratesFailure = { status: 500 };
    await openSaved(IN_KRONOR, language);
    await waitFor(() => expect(total(language)).toContain(text.ratesFailed));
    await expectTotals(language, { month: atLeast(language, 300) });
    showCost(language, "year");
    expect(total(language).split(text.notConverted)[1]).toMatch(/5[.,]000/);
    expect(total(language)).not.toContain("Synthetic detail");
    expect(total(language)).not.toContain(converted(language));
    const before = asked();
    costAccount.ratesFailure = null;
    await press(text.tryAgain);
    await expectTotals(language, { month: atLeast(language, 350) });
    expect(asked()).toBe(before + 1);
    for (const absent of [text.notConverted, text.ratesFailed]) expect(total(language)).not.toContain(absent);
    expect(tryAgain(language)).toEqual([]);
  });
});

describe("the exchange rates", () => {
  it("are asked for once, and nothing waits for them", async () => {
    const release = hold(`GET ${RATES}`);
    await openSaved(IN_KRONOR);
    await expectTotals("en", { month: "≥ €300" });
    expect(total()).toContain(own.notConverted);
    for (const absent of [own.ratesFailed, converted("en")]) expect(total()).not.toContain(absent);
    expect(tryAgain()).toEqual([]);
    enter("en", "personal", "40");
    await expectTotals("en", { month: "≥ €340" });
    await release();
    await expectTotals("en", { month: "≥ €390" });
    expect(total()).not.toContain(own.notConverted);
    choose(own.totalsIn, "SEK");
    await expectTotals("en", { month: "≥ SEK 3,900" });
    expect(asked()).toBe(1);
  });

  it.each([["the request fails", { status: 500 }], ["there is no connection", {}], ["the server has none", null]])(
    "are not missed while every amount is in the chosen currency, also when %s", async (_, failure) => {
      costAccount.rates = {};
      costAccount.ratesFailure = failure;
      await openSaved(withCosts({ rent: paid("month", 300), food: paid("month", 0, { currency: "SEK" }) }));
      await expectTotals("en", { month: "≥ €300" });
      for (const absent of [own.notConverted, own.ratesFailed, converted("en")]) expect(total()).not.toContain(absent);
      expect(tryAgain()).toEqual([]);
      // In another currency, nothing can be converted. The amounts stay visible in their own.
      choose(own.totalsIn, "RON");
      await waitFor(() => expect(total()).toContain(own.ratesFailed));
      expect(tryAgain()).toHaveLength(1);
      showCost("en", "year");
      expect(total().split(own.notConverted)[1]).toContain(money("en", 3000));
      expect(total()).not.toMatch(/RON 0(?!\d)/);
    });

  it("can be there for one currency and not for another", async () => {
    costAccount.rates = { SEK: { per_euro: 10, date: "2027-01-08" } };
    await openSaved(withCosts({ rent: paid("month", 1000, { currency: "SEK" }), food: paid("month", 700, { currency: "ISK" }), personal: cost("month") }));
    await expectTotals("en", { month: "≥ €100" });
    const apart = total().split(own.notConverted)[1];
    expect(apart).toContain("ISK");
    expect(total()).toContain(converted("en"));
    expect(total()).toContain(own.ratesFailed);
  });

  it("are not needed for an empty estimate", async () => {
    costAccount.ratesFailure = { status: 500 };
    await openSaved(content({ currency: "RON" }));
    await expectTotals("en", { month: own.none });
    expect(total()).not.toContain(own.ratesFailed);
  });
});
