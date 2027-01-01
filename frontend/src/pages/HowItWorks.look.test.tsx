/** "How does our AI work?" (docs/decisions/0039-new-look.md). Everything is real except HTTP, the screen and the clock. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import { LANGUAGES, type Language } from "@/test/comparisonFixtures";
import { openSite, textOf, type Copy } from "@/test/quizResults";
import { fakeScreen, lookText, ownControls, reduceMotion, seconds, stopClock } from "@/test/look";

let onScreen: ReturnType<typeof fakeScreen>;
let copy: Copy;
beforeEach(() => {
  onScreen = fakeScreen();
  stopClock();
});
afterEach(() => { vi.useRealTimers(); });

const open = async (language: Language = "en") => { copy = await openSite("/how-it-works", language); };
const button = (step: number) => screen.getByRole("button", { name: copy.howItWorks.steps[step - 1].title });
/** The steps that are on, from 1. */
const on = () => {
  const marked = [...document.querySelectorAll("[aria-current=step]")];
  const steps = copy.howItWorks.steps.map((_, index) => index + 1).filter((step) => marked.includes(button(step)));
  expect(marked, "every mark is on a button of a step").toHaveLength(steps.length);
  return steps;
};

describe.each(LANGUAGES)("the page about the AI in %s", (language) => {
  it.each(["with", "without"])("has the old texts, a button for each step and the way to the quiz, %s IntersectionObserver", async (observer) => {
    if (observer === "without") Reflect.deleteProperty(window, "IntersectionObserver");
    await open(language);
    const page = textOf(document.body);
    const { titleBefore, titleHighlight, titleAfter, subtitle, steps } = copy.howItWorks;
    expect(screen.getByRole("heading", { level: 1, name: `${titleBefore} ${titleHighlight} ${titleAfter}` })).toBeInTheDocument();
    for (const each of [subtitle, ...steps.map(({ description }) => description)]) expect(page).toContain(each);
    expect(on()).toEqual([1]);
    fireEvent.click(button(3));
    expect(on()).toEqual([3]);
    // The icon is the button; the title beside it only names it.
    const titles = screen.getAllByText(steps[1].title).filter((each) => !each.closest("button"));
    expect(titles, "the title beside the button").not.toEqual([]);
    titles.forEach((each) => fireEvent.click(each));
    expect(on()).toEqual([3]);
    // A screen reader does not hear of the picture.
    expect(screen.queryAllByRole("img").filter((each) => !each.closest("nav, footer"))).toEqual([]);
    for (const canvas of document.querySelectorAll("canvas")) expect(canvas.closest("[aria-hidden=true]")).not.toBeNull();

    const ready = screen.getByText(lookText(language).ready);
    const links = ownControls().filter((each) => each.getAttribute("href") === "/quiz");
    expect(links).toHaveLength(1);
    expect(ready.compareDocumentPosition(links[0]) & Node.DOCUMENT_POSITION_PRECEDING).toBe(0);
    expect(button(5).compareDocumentPosition(ready) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
  });
});

describe("the steps play", () => {
  it("6 seconds each, again and again", async () => {
    await open();
    await onScreen.show();
    await seconds(1);
    for (const step of [1, 2, 3, 4, 5, 1, 2]) {
      expect(on()).toEqual([step]);
      await seconds(4);
      expect(on(), "4 seconds later").toEqual([step]);
      await seconds(2);
    }
  });

  it("on from the step that was pressed, which gets its whole time", async () => {
    await open();
    await onScreen.show();
    await seconds(4);
    fireEvent.click(button(4));
    expect(on()).toEqual([4]);
    await seconds(5);
    expect(on()).toEqual([4]);
    await seconds(2);
    expect(on()).toEqual([5]);
    await seconds(6);
    expect(on()).toEqual([1]);
  });

  it("only while the picture is on the screen", async () => {
    await open();
    await seconds(20);
    expect(on()).toEqual([1]);
    await onScreen.show();
    await seconds(7);
    expect(on()).toEqual([2]);
    await onScreen.show(false);
    await seconds(20);
    expect(on()).toEqual([2]);
    await onScreen.show();
    await seconds(7);
    expect(on()).toEqual([3]);
  });

  it("not with reduced motion: the last step is on until a button is pressed", async () => {
    reduceMotion();
    await open();
    await onScreen.show();
    expect(on()).toEqual([5]);
    await seconds(20);
    expect(on()).toEqual([5]);
    fireEvent.click(button(2));
    await seconds(20);
    expect(on()).toEqual([2]);
  });
});
