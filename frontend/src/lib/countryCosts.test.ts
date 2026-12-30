/** The other costs of each country ("Other costs of a country" in docs/decisions/0036-cost-calculator.md). They are real facts with a source. */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { en } from "@/i18n/en";
import { ro } from "@/i18n/ro";

interface CountryCost { id: string; amount: number | null; currency: string | null; frequency: string | null; source_url: string | null; checked: string | null }
const read = (): Record<string, CountryCost[]> => JSON.parse(readFileSync(path.resolve(__dirname, "countryCosts.json"), "utf8"));
const FIELDS = ["id", "amount", "currency", "frequency", "source_url", "checked"];

describe("countryCosts.json", () => {
  it("has the costs of the contract, in its order", () => {
    expect(Object.fromEntries(Object.entries(read()).map(([country, costs]) => [country, costs.map(({ id }) => id)]))).toEqual({
      DE: ["housing_deposit", "broadcasting", "semester_fee"],
      AT: ["housing_deposit", "student_union", "broadcasting", "booking_fees"],
      RO: ["housing_deposit", "room_price"],
      NL: ["housing_deposit", "booking_fees", "local_waste_tax", "job_insurance"],
      FR: ["housing_deposit", "campus_contribution", "home_insurance"],
      IT: ["housing_deposit", "regional_tax"],
      DK: ["housing_deposit", "rent_ahead"],
      GB: ["visa", "health_surcharge", "housing_deposit", "tv_licence"],
      other: ["housing_deposit", "university_deposit", "booking_fees"],
    });
  });

  it("has an amount only with its source and the day it was checked, and otherwise none of them", () => {
    const withAmount: unknown[] = [];
    for (const [country, costs] of Object.entries(read())) {
      for (const each of costs) {
        const where = `${country}/${each.id}`;
        expect(Object.keys(each).sort(), where).toEqual([...FIELDS].sort());
        const { amount, currency, frequency, source_url, checked } = each;
        if (amount === null) {
          expect([currency, frequency, source_url, checked], where).toEqual([null, null, null, null]);
          continue;
        }
        withAmount.push([where, amount, currency, frequency]);
        expect(new URL(source_url!).protocol, where).toBe("https:");
        expect(checked, where).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(new Date(checked!).toISOString().slice(0, 10), where).toBe(checked);
      }
    }
    expect(withAmount).toEqual([
      ["DE/broadcasting", 18.36, "EUR", "month"], ["AT/student_union", 26.2, "EUR", "semester"], ["FR/campus_contribution", 105, "EUR", "year"],
      ["GB/health_surcharge", 776, "GBP", "year"],
    ]);
  });

  it("holds no invented data", () => {
    expect(JSON.stringify(read())).not.toMatch(/invented|test (country|university)/i);
  });

  // How the dictionaries are built under `costs.country` is open; the ID is a key there.
  it.each([["English", en], ["Romanian", ro]])("has a name for every cost in %s", (_, copy) => {
    const texts = (copy as unknown as { costs?: { country?: object } }).costs?.country;
    expect(texts, "costs.country").toBeDefined();
    const textsUnder = (value: unknown, key: string): unknown[] => value && typeof value === "object"
      ? Object.entries(value).flatMap(([name, each]) => [...(name === key ? [each] : []), ...textsUnder(each, key)]) : [];
    const isText = (value: unknown): boolean => typeof value === "string" ? value.trim() !== "" : !!value && typeof value === "object" && Object.values(value).some(isText);
    const ids = new Set(Object.values(read()).flat().map(({ id }) => id));
    expect([...ids].filter((id) => !textsUnder(texts, id).some(isText))).toEqual([]);
  });
});
