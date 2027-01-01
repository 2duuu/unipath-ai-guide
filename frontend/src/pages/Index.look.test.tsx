/** The homepage (docs/decisions/0039-new-look.md). Everything is real except HTTP, the screen and, where something plays, the clock. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { LANGUAGES, type Language } from "@/test/comparisonFixtures";
import { address, expectPath, openSite, textOf } from "@/test/quizResults";
import { SERVICES, SOON, PAID, packageName } from "@/test/services";
import { SERVICE_ORDER, fakeScreen, lookText, ownControls, part, readExample, reduceMotion, seconds, stopClock, targetOf } from "@/test/look";

let onScreen: ReturnType<typeof fakeScreen>;
beforeEach(() => { onScreen = fakeScreen(); });
afterEach(() => {
  vi.useRealTimers();
  vi.doUnmock("@/lib/services.json");
});

const title = () => screen.getByRole("heading", { level: 1 }).closest<HTMLElement>("section")!;

/** Checks the choices and everything that the result says about them. */
function expectExample(language: Language, [field, country, limit]: number[]) {
  const text = lookText(language);
  const names = [text.choices[0][field], text.choices[1][country], text.choices[2][limit]];
  const { chosen, result } = readExample(language);
  expect(chosen).toEqual(names);
  const costs = text.costs as Record<string, string>;
  const fits = !(country === 0 && limit === 0);
  const others = [...text.choices[0], ...text.choices[1], ...Object.values(costs), text.within, text.over];
  const expected = [names[0], names[1], costs[names[1]], fits ? text.within : text.over];
  expect(others.filter((each) => result.includes(each)).sort()).toEqual(expected.sort());
}
const START = [1, 1, 0];
const END = [0, 0, 1];
const choose = (language: Language, question: number, choice: number) =>
  fireEvent.click(within(part(lookText(language).example)).getByRole("radio", { name: lookText(language).choices[question][choice] }));

describe.each(LANGUAGES)("the homepage in %s", (language) => {
  const text = lookText(language);

  it("has its parts in the order of the contract, each with its texts", async () => {
    const copy = await openSite("/", language);
    const page = textOf(document.body);
    const parts = [
      copy.hero.subtitle, text.free, copy.features.title, text.servicesIntro, copy.ai.title, copy.ai.subtitle, text.path, text.example, text.parents, text.last,
      copy.cta.title, copy.cta.subtitle,
    ];
    expect(parts.filter((each) => !page.includes(each)), "missing").toEqual([]);
    const places = parts.map((each) => page.indexOf(each));
    expect(places).toEqual([...places].sort((a, b) => a - b));
    for (const { title: name, description } of copy.ai.items) {
      expect(textOf(part(copy.ai.title))).toContain(name);
      expect(textOf(part(copy.ai.title))).toContain(description);
    }
    for (const step of text.pathSteps) expect(within(part(text.path)).getAllByText(step), step).not.toEqual([]);
    for (const { value, label } of copy.hero.stats) {
      expect(textOf(title())).toContain(value);
      expect(textOf(title())).toContain(label);
    }
  });

  it("leads from the title to the part about the AI and to the example, and from there to the page about the AI", async () => {
    const copy = await openSite("/", language);
    const link = (name: string) => within(title()).getByRole("link", { name });
    expect(targetOf(link(copy.hero.badge))).toContainElement(screen.getByRole("heading", { name: copy.ai.title }));
    expect(targetOf(link(text.exampleLink))).toContainElement(screen.getByRole("heading", { name: text.example }));
    expect(within(part(copy.ai.title)).getByRole("link", { name: text.aiLink })).toHaveAttribute("href", "/how-it-works");
  });

  // Regression guard: this passes before the change too.
  it.each([false, true])("opens the quiz from the title; after a started quiz (%s) it starts again", async (started) => {
    if (started) {
      localStorage.setItem("quizStarted", "true");
      localStorage.setItem("quizProgress", "synthetic");
    }
    const copy = await openSite("/", language);
    fireEvent.click(within(title()).getByRole("button", { name: started ? copy.hero.restartQuiz : copy.hero.startQuiz }));
    await expectPath("/quiz");
    expect(localStorage.getItem("quizProgress")).toBeNull();
  });

  it("invites to the quiz once more near the end", async () => {
    await openSite("/", language);
    const words = screen.getByText(text.last);
    const control = words.closest<HTMLElement>("a, button") ?? words.closest("section")!.querySelector<HTMLElement>("a, button")!;
    fireEvent.click(control);
    await expectPath("/quiz");
  });

  /** The services in the order of the page, and whether the smallest part with only this service says "Coming soon". */
  const readServices = (heading: string) => {
    const section = part(heading);
    const names = text.services;
    return SERVICE_ORDER.map((id) => {
      let entry = within(section).getByText(names[id]);
      const alone = (element: HTMLElement) => SERVICE_ORDER.every((other) => other === id || !textOf(element).includes(names[other]));
      while (entry.parentElement !== section && alone(entry.parentElement!)) entry = entry.parentElement!;
      return { id, entry, soon: textOf(entry).includes(SOON[language]) };
    }).sort((a, b) => (a.entry.compareDocumentPosition(b.entry) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1)).map(({ id, soon }) => ({ id, soon }));
  };

  it("has eight services without links, and says which ones are coming soon", async () => {
    const copy = await openSite("/", language);
    const soon = SERVICES.filter(({ status }) => status === "coming_soon").map(({ id }) => id);
    expect(readServices(copy.features.title)).toEqual(SERVICE_ORDER.map((id) => ({ id, soon: soon.includes(id) })));
    expect(part(copy.features.title).querySelectorAll("a, button")).toHaveLength(0);
  });

  it("takes what is coming soon from the one list of services", async () => {
    const list = SERVICES.map((each) => ({ ...each, status: each.id === "documents" ? "coming_soon" : "available" }));
    vi.doMock("@/lib/services.json", () => ({ default: list }));
    const copy = await openSite("/", language);
    expect(readServices(copy.features.title).filter(({ soon }) => soon).map(({ id }) => id)).toEqual(["documents"]);
  });

  it("has no packages and no invented reviews", async () => {
    const copy = await openSite("/", language);
    for (const tier of PAID) expect(screen.queryByRole("heading", { name: packageName(language, tier) }), tier).toBeNull();
    expect(ownControls().filter((each) => each.getAttribute("href")?.startsWith("/packages"))).toEqual([]);
    expect(screen.queryByRole("button", { name: copy.packages.details.view })).toBeNull();
    expect(text.gone.filter((each) => textOf(document.body).includes(each))).toEqual([]);
  });

  it("says in the example and in the part for parents that the numbers are invented", async () => {
    await openSite("/", language);
    for (const heading of [text.example, text.parents]) {
      expect(textOf(part(heading)), heading).toContain("Example University");
      expect(textOf(part(heading)), heading).toContain(text.invented);
    }
  });

  describe("the example", () => {
    it("has three questions with one choice each, and starts as the contract says", async () => {
      await openSite("/", language);
      const section = part(text.example);
      expect(within(section).getAllByRole("radiogroup")).toHaveLength(3);
      for (const [index, name] of text.questions.entries()) {
        const radios = within(within(section).getByRole("radiogroup", { name })).getAllByRole("radio");
        expect(radios).toHaveLength(text.choices[index].length);
        for (const [place, choice] of text.choices[index].entries()) expect(radios[place]).toHaveAccessibleName(choice);
      }
      await waitFor(() => expectExample(language, START), { timeout: 3000 });
      const { result } = readExample(language);
      if (text.taught) expect(result).toContain(text.taught);
      else expect(result).not.toMatch(/Taught/);
    });

    it("follows every choice of the visitor", async () => {
      stopClock();
      await openSite("/", language);
      for (const field of [2, 0]) {
        choose(language, 0, field);
        for (const country of [0, 1]) {
          choose(language, 1, country);
          for (const limit of [0, 1, 2]) {
            choose(language, 2, limit);
            await seconds(3);
            expectExample(language, [field, country, limit]);
          }
        }
      }
    });
  });
});

describe("the example plays", () => {
  it("only on the screen, once, to its last state", async () => {
    stopClock();
    await openSite("/");
    await seconds(20);
    expectExample("en", START);
    await onScreen.show();
    await seconds(20);
    expectExample("en", END);
    await onScreen.show(false);
    await onScreen.show();
    for (let count = 0; count < 10; count++) {
      await seconds(2);
      expectExample("en", END);
    }
  });

  it.each([0, 1, 2, 4])("until the visitor chooses something, here after %s seconds", async (after) => {
    stopClock();
    await openSite("/");
    await onScreen.show();
    await seconds(after);
    choose("en", 0, 2); // Psychology is not in what plays
    const { chosen } = readExample("en");
    expect(chosen[0]).toBe("Psychology");
    await seconds(20);
    expect(readExample("en").chosen).toEqual(chosen);
  });

  it("not at all with reduced motion, which shows the last state at once", async () => {
    stopClock();
    reduceMotion();
    await openSite("/");
    expectExample("en", END);
    await onScreen.show();
    await seconds(20);
    expectExample("en", END);
    choose("en", 2, 0);
    expectExample("en", [0, 0, 0]);
  });
});

it("has every text and a working example without IntersectionObserver", async () => {
  Reflect.deleteProperty(window, "IntersectionObserver");
  const copy = await openSite("/");
  const text = lookText("en");
  for (const heading of [copy.features.title, copy.ai.title, text.path, text.example, text.parents, copy.cta.title]) expect(part(heading)).toBeInTheDocument();
  choose("en", 0, 2);
  choose("en", 1, 0);
  choose("en", 2, 0);
  await waitFor(() => expectExample("en", [2, 0, 0]), { timeout: 3000 });
});

describe.each(LANGUAGES)("the free session in %s", (language) => {
  it.each(["/", "/packages"])("is booked from %s in the form for a session", async (path) => {
    const copy = await openSite(path, language);
    const section = part(copy.cta.title);
    expect(within(section).getByRole("link", { name: copy.cta.contactUs })).toHaveAttribute("href", "/contact");
    fireEvent.click(within(section).getByRole("link", { name: copy.cta.book }));
    await waitFor(() => expect(address()).toBe("/contact#session"));
    const form = document.getElementById("session");
    expect(form).toContainElement(screen.getByRole("button", { name: copy.contact.bookSession }));
    expect(form).not.toContainElement(screen.getByRole("button", { name: copy.contact.sendMessage }));
  });
});
