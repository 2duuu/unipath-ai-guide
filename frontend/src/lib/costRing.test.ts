/** The ring that shows how the costs are split ("The chart" in docs/decisions/0036-cost-calculator.md). */
import { describe, expect, it } from "vitest";
import { COST_COLORS, ringOf } from "@/lib/costRing";

type Groups = Parameters<typeof ringOf>[0];

it("has the contract's color for each group", () => {
  expect(COST_COLORS).toEqual({ home: "#1d5fa8", food: "#eda100", transport: "#1baf7a", university: "#4a3aa7", other: "#e34948" });
});

describe("the slices", () => {
  it.each<[string, Groups, [string, number, number][]]>([
    ["follow each other in the given order, each as long as its share", [
      { id: "home", share: 40 }, { id: "food", share: 26 }, { id: "transport", share: 3 }, { id: "university", share: 30 }, { id: "other", share: 1 },
    ], [["home", 0, 0.4], ["food", 0.4, 0.66], ["transport", 0.66, 0.69], ["university", 0.69, 0.99], ["other", 0.99, 1]]],
    ["leave out a share that is not known or 0", [
      { id: "home", share: 76 }, { id: "food", share: null }, { id: "transport", share: 0 }, { id: "university", share: 24 }, { id: "other", share: null },
    ], [["home", 0, 0.76], ["university", 0.76, 1]]],
    ["are one whole circle for a single group", [{ id: "food", share: 100 }, { id: "transport", share: null }], [["food", 0, 1]]],
    ["are none without a known share", [{ id: "home", share: null }, { id: "food", share: null }], []],
    ["are none without groups", [], []],
  ])("%s", (_, groups, expected) => {
    const slices = ringOf(groups);
    expect(slices.map(({ id }) => id)).toEqual(expected.map(([id]) => id));
    for (const [index, [id, start, end]] of expected.entries()) {
      expect(slices[index].start, id).toBeCloseTo(start, 9);
      expect(slices[index].end, id).toBeCloseTo(end, 9);
    }
  });
});
