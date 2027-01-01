/**
 * Helpers for the public pages (docs/decisions/0039-new-look.md): a screen that scrolls, a clock, and the parts of a page by heading.
 * The new texts are in lookText.json, written out from the contract.
 */
import { expect, vi } from "vitest";
import { act, screen, within } from "@testing-library/react";
import texts from "./lookText.json";
import type { Language } from "./comparisonFixtures";
import { textOf } from "./quizResults";

export const lookText = (language: Language) => texts[language];
export const SERVICE_ORDER = Object.keys(texts.en.services) as (keyof typeof texts.en.services)[];

/** An IntersectionObserver that says for everything on the page whether it is on the screen. Nothing is, at first. */
export function fakeScreen() {
  let visible = false;
  const observers = new Set<{ tell: (targets?: Element[]) => void }>();
  vi.stubGlobal("IntersectionObserver", class {
    root = null;
    rootMargin = "0px";
    thresholds = [0];
    targets = new Set<Element>();
    constructor(private callback: IntersectionObserverCallback) {
      observers.add(this);
    }
    tell(targets = [...this.targets]) {
      if (!targets.length) return;
      this.callback(targets.map((target) => {
        const box = target.getBoundingClientRect();
        return { target, isIntersecting: visible, intersectionRatio: visible ? 1 : 0, time: performance.now(), boundingClientRect: box, intersectionRect: box, rootBounds: null };
      }), this as unknown as IntersectionObserver);
    }
    observe(target: Element) {
      this.targets.add(target);
      // As a browser does, it also reports the first state.
      queueMicrotask(() => this.targets.has(target) && this.tell([target]));
    }
    unobserve(target: Element) { this.targets.delete(target); }
    disconnect() { this.targets.clear(); observers.delete(this); }
    takeRecords() { return []; }
  });
  return {
    show: (value = true) => act(async () => {
      visible = value;
      for (const observer of [...observers]) observer.tell();
    }),
  };
}

/** Call it before the site opens, and then use `seconds` instead of waiting. */
export const stopClock = () =>
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "requestAnimationFrame", "cancelAnimationFrame", "performance", "Date"] });
export const seconds = (count: number) => act(async () => { await vi.advanceTimersByTimeAsync(count * 1000); });

export const reduceMotion = () => vi.spyOn(window, "matchMedia").mockImplementation((query) => ({
  matches: /prefers-reduced-motion(?!: *no-preference)/.test(query), media: query, onchange: null,
  addListener: () => {}, removeListener: () => {}, addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => true,
}));

/** The section with this heading. */
export function part(heading: string) {
  const section = screen.getByRole("heading", { name: heading }).closest<HTMLElement>("section");
  expect(section, `the section "${heading}"`).not.toBeNull();
  return section!;
}
/** Links and buttons of the page itself, without the header and the footer. */
export const ownControls = () =>
  [...screen.queryAllByRole("link"), ...screen.queryAllByRole("button")].filter((each) => !each.closest("nav, footer"));

/** What a link within the page leads to. */
export function targetOf(link: HTMLElement) {
  const address = new URL((link as HTMLAnchorElement).href);
  expect(address.pathname, "a link within the page").toBe(window.location.pathname);
  const target = document.getElementById(address.hash.slice(1));
  expect(target, `the target ${address.hash}`).not.toBeNull();
  return target!;
}

/** The choices of the example, one per question, and the result beside them. */
export function readExample(language: Language) {
  const text = lookText(language);
  const section = part(text.example);
  const groups = text.questions.map((name) => within(section).getByRole("radiogroup", { name }));
  const chosen = groups.map((group) => within(group).getAllByRole("radio")
    .filter((radio) => (radio as HTMLInputElement).checked || radio.getAttribute("aria-checked") === "true")
    .map((radio) => text.choices.flat().find((name) => within(group).queryByRole("radio", { name }) === radio)));
  const rest = section.cloneNode(true) as HTMLElement;
  rest.querySelectorAll("[role=radiogroup]").forEach((group) => group.remove());
  return { chosen: chosen.flat(), result: textOf(rest) };
}
