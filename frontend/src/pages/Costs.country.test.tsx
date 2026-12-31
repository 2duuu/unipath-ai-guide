/**
 * The costs that a student may not expect, by country, and further costs with a name of their own (docs/decisions/0036-cost-calculator.md,
 * "Page" and "Other costs of a country"). Everything is real except HTTP and the clock. The names of the countries' costs are open in the contract.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fireEvent, waitFor, within } from "@testing-library/react";
import { LANGUAGES, type Language } from "@/test/comparisonFixtures";
import { errorOf, resetClock } from "@/test/applications";
import { say } from "@/test/documents";
import { textOf } from "@/test/quizResults";
import { main, page, seconds } from "@/test/training";
import {
  COST_TEXT, atLeast, choose, content, cost, costGroup, expectTotals, field, live, missing, openNew, openSaved, optionsOf, paid, press, savedContent, signedIn, startClock,
  totalRegion, type, withCosts,
} from "@/test/costs";

beforeEach(() => {
  startClock();
  signedIn();
});
afterEach(resetClock);

const RADIO = "https://www.rundfunkbeitrag.de/buergerinnen-und-buerger/informationen/informationen-fuer-studierende";
const addButtons = (language: Language) => page().queryAllByRole("button", { name: new RegExp(`^${COST_TEXT[language].add}`) });
const externalLinks = () => page().queryAllByRole<HTMLAnchorElement>("link").map(({ href }) => href);
const RENT = withCosts({ rent: paid("month", 300) });

describe.each(LANGUAGES)("other costs of a country in %s", (language) => {
  const text = COST_TEXT[language];

  it("are shown with their amount and source, and count only after the student adds them", async () => {
    await openSaved(RENT, language);
    expect(textOf(main())).toContain(text.expect);
    expect(addButtons(language)).toEqual([]);
    choose(text.country, text.germany);
    await waitFor(() => expect(textOf(main())).toContain(say(text.alsoPay, { country: text.germany })));
    expect(textOf(main())).toMatch(language === "en" ? /€18\.36\s+per month/ : /18,36 €\s+pe lună/);
    expect(externalLinks()).toContain(RADIO);
    // The deposit and the semester fee have no amount, so they have no button.
    expect(addButtons(language)).toHaveLength(1);
    await expectTotals(language, { month: atLeast(language, 300) });

    fireEvent.click(addButtons(language)[0]);
    await expectTotals(language, { month: atLeast(language, 318) });
    expect(addButtons(language)).toEqual([]);
    expect(textOf(main())).toContain(text.added);
    await seconds(2.5);
    await waitFor(() => expect(savedContent().extras).toEqual([{ name: expect.stringMatching(/\S/), from: "DE/broadcasting", cost: paid("month", 18.36) }]));
    expect(savedContent().country).toBe("DE");

    // It is a cost like any other, with its name, and can be taken away.
    const extra = costGroup(savedContent().extras[0].name);
    type(text.amount, "20", extra);
    await expectTotals(language, { month: atLeast(language, 320) });
    fireEvent.click(within(extra).getByRole("button", { name: new RegExp(`^${text.remove}`) }));
    await waitFor(() => expect(addButtons(language)).toHaveLength(1));
    await expectTotals(language, { month: atLeast(language, 300) });
  });

  it("change with the country, and what was added stays", async () => {
    await openSaved(content({ country: "DE", extras: [{ name: "Radio", from: "DE/broadcasting", cost: paid("month", 18.36) }] }), language);
    choose(text.country, text.austria);
    await waitFor(() => expect(textOf(main())).toContain(say(text.alsoPay, { country: text.austria })));
    expect(textOf(main())).toMatch(language === "en" ? /€26\.20\s+per semester/ : /26,20 €\s+pe semestru/);
    expect(externalLinks()).not.toContain(RADIO);
    expect(addButtons(language)).toHaveLength(1);
    expect(costGroup("Radio")).toBeInTheDocument();
  });

  it("can be added by the student, with a name and any frequency", async () => {
    await openSaved(RENT, language);
    await press(text.addAnother);
    const name = await waitFor(() => field(text.name));
    fireEvent.change(name, { target: { value: "Synthetic gym" } });
    const extra = () => costGroup("Synthetic gym");
    await waitFor(extra);
    expect(optionsOf(text.howOften, extra()).sort()).toEqual(Object.values(text.frequencies).sort());
    await waitFor(() => expect(within(totalRegion(language)).getAllByRole("button", { name: "Synthetic gym" })).not.toEqual([]));
    choose(text.howOften, text.frequencies.once, extra());
    type(text.amount, "75", extra());
    await expectTotals(language, { month: atLeast(language, 300), start: atLeast(language, 375), year: atLeast(language, 3075) });
    await seconds(2.5);
    await waitFor(() => expect(savedContent().extras).toEqual([{ name: "Synthetic gym", from: null, cost: paid("once", 75) }]));
  });
});

describe("a further cost", () => {
  it("counts at home too, and is missing while its amount is wrong", async () => {
    await openSaved(content({ housing: "home", extras: [{ name: "Gym", from: null, cost: paid("month", 20) }] }));
    await expectTotals("en", { month: atLeast("en", 20) });
    type(COST_TEXT.en.amount, "abc", costGroup("Gym"));
    await waitFor(() => expect(errorOf(field(COST_TEXT.en.amount, costGroup("Gym")))).not.toBe(""));
    expect(within(totalRegion()).getAllByRole("button", { name: "Gym" })).not.toEqual([]);
    live("en", "campus");
    expect(costGroup("Gym")).toBeInTheDocument();
  });

  it("can be there at most 20 times", async () => {
    await openSaved(content({ extras: Array.from({ length: 19 }, (_, index) => ({ name: `Cost ${index}`, from: null, cost: cost("month") })) }));
    await press(COST_TEXT.en.addAnother);
    await waitFor(() => {
      const [button] = page().queryAllByRole<HTMLButtonElement>("button", { name: COST_TEXT.en.addAnother });
      expect(!button || button.disabled || button.getAttribute("aria-disabled") === "true").toBe(true);
    });
  });
});

it("shows whom to ask, without a button, in a country without any amount", async () => {
  await openNew();
  choose(COST_TEXT.en.country, "Romania");
  await waitFor(() => expect(textOf(main())).toContain(say(COST_TEXT.en.alsoPay, { country: "Romania" })));
  expect(addButtons("en")).toEqual([]);
  expect(missing("en"), "the list changes no total").toHaveLength(15);
  await expectTotals("en", { month: COST_TEXT.en.none });
});
