/**
 * The page "Documents", which takes none yet, and the links to it
 * (docs/decisions/0021-applications-and-deadlines.md, "Page /documents"). Everything is real except HTTP.
 */
import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { LANGUAGES, type Language } from "@/test/comparisonFixtures";
import { TEXT, buttons, links, loose, onPage, pageText, signedIn } from "@/test/applications";
import { UI, address, expectPath, openSite, server, signOut, textOf } from "@/test/quizResults";

const findTitle = (language: Language) => screen.findByRole("heading", { level: 1, name: TEXT[language].documents });
const VISITORS = [
  { visitor: "a signed-out student", arrive: () => {} },
  { visitor: "a student without the package", arrive: () => signedIn({ canEdit: false }) },
  { visitor: "a student with the package", arrive: () => signedIn() },
];

describe.each(LANGUAGES)("the page for documents in %s", (language) => {
  const text = TEXT[language];

  it.each(VISITORS)("is open to $visitor and takes no file", async ({ arrive }) => {
    arrive();
    const picker = vi.spyOn(HTMLInputElement.prototype, "click");
    await openSite("/documents", language);
    await findTitle(language);
    // The place of the CV and the letter, without a word about packages.
    expect(pageText()).toContain("CV");
    expect(pageText()).toMatch(loose(language, "letter"));
    expect(links("/packages")).toEqual([]);
    expect(screen.getByRole("heading", { level: 2, name: text.review })).toBeInTheDocument();

    const requests = server.sent.length + server.fetched.length;
    const [upload] = buttons(text.upload);
    expect(upload).toBeDefined();
    fireEvent.click(upload);
    await waitFor(() => expect(textOf(document.body)).toContain(text.notAvailable));
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 20))));
    expect(document.querySelector("input[type=file]")).toBeNull();
    expect(picker).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog") ?? screen.queryByRole("alertdialog")).toBeNull();
    expect(vi.mocked(window.alert)).not.toHaveBeenCalled();
    expect(server.sent.length + server.fetched.length).toBe(requests);
    expect(address()).toBe("/documents");
  });
});

describe.each(LANGUAGES)("the links to the page for documents in %s", (language) => {
  const { documents } = TEXT[language];
  const packageMenu = () => document.querySelector<HTMLElement>("nav [aria-haspopup=menu]");
  const headerLinks = () => screen.queryAllByRole("link", { name: documents }).filter((link) => !onPage(link));

  it.each([true, false])("include one in the package menu after the comparison, with the package: %s", async (canEdit) => {
    signedIn({ canEdit });
    await openSite("/contact", language);
    await waitFor(() => expect(packageMenu()).not.toBeNull());
    fireEvent.keyDown(packageMenu()!, { key: "Enter" });
    const [first, second] = await screen.findAllByRole("menuitem");
    expect(first).toHaveAccessibleName(UI[language].comparePrograms);
    expect(second).toHaveAccessibleName(documents);
    fireEvent.click(second);
    await expectPath("/documents");
    await findTitle(language);
  });

  it("include one in the mobile menu, which closes", async () => {
    signedIn();
    const copy = await openSite("/contact", language);
    const toggle = () => screen.getByRole("button", { name: copy.nav.toggleMenu });
    fireEvent.click(toggle());
    await waitFor(() => expect(headerLinks()).toHaveLength(1));
    fireEvent.click(headerLinks()[0]);
    await expectPath("/documents");
    await findTitle(language);
    expect(toggle()).toHaveAttribute("aria-expanded", "false");
  });

  it("are gone after signing out", async () => {
    signedIn();
    const copy = await openSite("/contact", language);
    fireEvent.click(screen.getByRole("button", { name: copy.nav.toggleMenu }));
    await waitFor(() => expect(headerLinks()).toHaveLength(1));
    act(() => signOut());
    expect(headerLinks()).toEqual([]);
    expect(packageMenu()).toBeNull();
  });
});
