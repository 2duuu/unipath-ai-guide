/** Found while verifying the rephrasing (docs/decisions/0031-rephrasing-with-ai-in-the-cv.md). No AI is ever called. All texts are invented. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, fireEvent } from "@testing-library/react";
import { HOME_ZONE, clock, resetClock } from "@/test/applications";
import { CV_TEXT, aiSays, askedAi, button, cvAccount, entry, field, flush, goTo, holdAi, main, openCv, page, queryButton, savedContent, savedPart, screenOf, seconds, signedIn, type, type Rephrased } from "@/test/training";

vi.setConfig({ testTimeout: 30_000 });
const text = CV_TEXT.en.rephrase;

beforeEach(() => {
  clock("2027-01-10T10:00:00Z", HOME_ZONE, true);
  signedIn();
  cvAccount.rephrase = { services: ["Synthetic Cloud"] };
  screenOf(1280);
});
afterEach(() => {
  vi.restoreAllMocks();
  resetClock();
});

async function press(target: HTMLElement) {
  act(() => target.focus());
  fireEvent.click(target);
  await flush();
}

it("the way back of a deleted entry is not offered in the next one, which has the same details", async () => {
  const version = "Built a site for the club.";
  savedPart("activities", [entry("activities", { title: "Synthetic first", details: "I enjoy the club" }), entry("activities", { title: "Synthetic second", details: version })]);
  await openCv();
  await goTo("activities");
  await seconds(1.1);
  aiSays({ suggestions: [version] });
  await press(button(text.start));
  await press(page().getByRole("button", { name: (name) => name.startsWith(text.use) }));
  expect(queryButton(text.undo)).not.toBeNull();
  vi.spyOn(window, "confirm").mockReturnValue(true);
  await press(button("Delete this entry"));
  expect(field("activities", "title")).toHaveValue("Synthetic second");
  expect(queryButton(text.undo), "it would put the deleted text into this entry").toBeNull();
});

async function openWith(details: string) {
  savedPart("activities", [entry("activities", { title: "Synthetic club", details })]);
  await openCv();
  await goTo("activities");
  await seconds(1.1);
}
const uses = () => page().getAllByRole("button", { name: (name) => name.startsWith(text.use) });

it.each([
  ["a question", { question: "Who used it?" }, "Who used it?"], ["suggestions", { suggestions: ["Built a site."] }, "Built a site."],
] as const)("%s does not take the focus from another field", async (_, reply, shown) => {
  await openWith("I enjoy the club");
  const release = holdAi(reply as Rephrased);
  await press(button(text.start));
  act(() => field("activities", "place").focus());
  type("activities", "place", "Synthetic sch");
  await release();
  expect(main().textContent).toContain(shown);
  expect(field("activities", "place")).toHaveFocus();
});

it("a text typed after a used version is the one that comes back", async () => {
  await openWith("I enjoy the club");
  aiSays({ suggestions: ["Built a site."] }, { suggestions: ["Built the site."] });
  await press(button(text.start));
  await press(uses()[0]);
  type("activities", "details", "Built a site with friends.");
  await seconds(1.1);
  await press(button(text.start));
  await press(uses()[0]);
  await press(button(text.undo));
  expect(field("activities", "details")).toHaveValue("Built a site with friends.");
});

it("tabs become spaces, in an answer and in a used version", async () => {
  await openWith("I enjoy the club");
  aiSays({ question: "Who used it?" }, { suggestions: ["Built\ta site."] });
  await press(button(text.start));
  fireEvent.change(main().querySelector("textarea:focus")!, { target: { value: "the\tclub" } });
  await press(button(text.continue));
  expect(askedAi()[1].answers).toEqual([{ question: "Who used it?", answer: "the club" }]);
  await press(uses()[0]);
  await seconds(6);
  expect(savedContent("activities")).toEqual([entry("activities", { title: "Synthetic club", details: "Built a site." })]);
});

/** What a screen reader says by itself about the AI: the status inside this part. */
const status = (title: string) => page().getByRole("heading", { name: title }).closest("section")!.querySelector("[role=status]")!;

it.each(["en", "ro"] as const)("says that the AI has answered while the student is in another field, in %s", async (language) => {
  const own = CV_TEXT[language].rephrase;
  savedPart("activities", [entry("activities", { title: "Synthetic", details: language === "en" ? "I enjoy the club" : "Îmi place la club" })]);
  await openCv(language);
  await goTo("activities", language);
  await seconds(1.1);
  const place = field("activities", "place", language);
  const live = status(own.title);
  for (const reply of [{ question: "Synthetic?" }, { suggestions: ["Synthetic version."] }]) {
    const release = holdAi(reply);
    await press(queryButton(own.start) ?? button(own.skip));
    expect(live).toHaveTextContent(own.working);
    act(() => place.focus());
    await release();
    expect(live, "the same live region, so that the change is read").toHaveTextContent(own.ready);
    expect(live.isConnected).toBe(true);
    expect(place).toHaveFocus();
  }
  // It goes away together with the suggestions.
  type("activities", "title", "Synthetic other", language);
  await seconds(1.1);
  expect(live).toHaveTextContent(/^$/);
});

it("says nothing more when the focus goes to the answer, or when the AI fails", async () => {
  await openWith("I enjoy the club");
  aiSays({ question: "Who used it?" });
  await press(button(text.start));
  expect(status(text.title)).toHaveTextContent(/^$/);
  const release = holdAi({ fallback_reason: "invalid_output" });
  await press(button(text.skip));
  act(() => field("activities", "place").focus());
  await release();
  expect(status(text.title)).toHaveTextContent(/^$/);
  expect(page().getByRole("alert")).toHaveTextContent(text.failures.invalid_output);
  expect(field("activities", "place")).toHaveFocus();
});
