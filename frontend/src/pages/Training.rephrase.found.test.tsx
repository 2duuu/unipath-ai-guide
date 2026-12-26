/** Found while verifying the rephrasing (docs/decisions/0031-rephrasing-with-ai-in-the-cv.md). No AI is ever called. All texts are invented. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, fireEvent } from "@testing-library/react";
import { HOME_ZONE, clock, resetClock } from "@/test/applications";
import { CV_TEXT, aiSays, button, cvAccount, entry, field, flush, goTo, openCv, page, queryButton, savedPart, screenOf, seconds, signedIn } from "@/test/training";

vi.setConfig({ testTimeout: 30_000 });
const text = CV_TEXT.en.rephrase;

beforeEach(() => {
  clock("2027-01-10T10:00:00Z", HOME_ZONE, true);
  signedIn();
  cvAccount.rephrase = { service: "Synthetic Cloud" };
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
