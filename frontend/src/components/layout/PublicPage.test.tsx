/** What has appeared on a page stays there when the student changes the language. */
import { fireEvent, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { ro } from "@/i18n/ro";
import { fakeScreen } from "@/test/look";
import { openSite } from "@/test/quizResults";

it("keeps everything visible after a change of language", async () => {
  const onScreen = fakeScreen();
  await openSite("/", "en");
  await onScreen.show();
  const hidden = () => [...document.querySelectorAll(".calm:not(.on)")].map((part) => part.textContent);
  expect(hidden()).toEqual([]);
  fireEvent.click(screen.getAllByRole("button", { name: /^(RO|Română)/ })[0]);
  expect(document.querySelector("h1")).toHaveTextContent(ro.hero.titleBefore);
  expect(hidden()).toEqual([]);
});
