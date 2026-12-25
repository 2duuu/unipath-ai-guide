/** Someone who uses only the keyboard goes on at the heading of the page they opened. */
import { beforeEach, expect, it } from "vitest";
import { fireEvent, waitFor } from "@testing-library/react";
import { links } from "@/test/applications";
import { expectPath } from "@/test/quizResults";
import { CARDS, CV, heading, openCards, signedIn } from "@/test/training";

beforeEach(() => signedIn());

it("moves the focus to the heading when the CV is opened from its card, and on the way back", async () => {
  await openCards("en");
  await waitFor(() => expect(links(CV)).toHaveLength(1));
  fireEvent.click(links(CV)[0]);
  await expectPath(CV);
  await waitFor(() => expect(heading(1, "CV")[0]).toHaveFocus());
  fireEvent.click(links(CARDS)[0]);
  await expectPath(CARDS);
  await waitFor(() => expect(heading(1)[0]).toHaveFocus());
});
