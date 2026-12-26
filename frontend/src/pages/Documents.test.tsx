/**
 * The section "Document review" of the page "Documents", which takes none yet, and the links to the page
 * (docs/decisions/0021-applications-and-deadlines.md 0024-document-checklist.md and 0026-one-list-of-services.md). Everything is real except HTTP.
 * The checklist: Documents.view.test.tsx and Documents.forms.test.tsx.
 */
import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { LANGUAGES, type Language } from "@/test/comparisonFixtures";
import { TEXT, addApplication, buttons, links, onPage, pageText, signedIn } from "@/test/applications";
import { DOCS } from "@/test/documents";
import { settle } from "@/test/reminders";
import { CARDS, CV_TEXT } from "@/test/training";
import { address, expectPath, openSite, server, signOut, textOf } from "@/test/quizResults";

const findTitle = (language: Language) => screen.findByRole("heading", { level: 1, name: TEXT[language].documents });
const VISITORS = [
  { visitor: "a signed-out student", arrive: () => {}, needsPackage: false },
  // Without anything saved the page is locked: Applications.locked.test.tsx.
  { visitor: "a student without the package who has an application", needsPackage: true, arrive: () => {
    signedIn({ canEdit: false });
    addApplication();
  } },
  { visitor: "a student with the package", arrive: () => signedIn(), needsPackage: false },
];

describe.each(LANGUAGES)("the page for documents in %s", (language) => {
  const text = TEXT[language];

  it.each(VISITORS)("is open to $visitor and takes no file", async ({ arrive, needsPackage }) => {
    arrive();
    const picker = vi.spyOn(HTMLInputElement.prototype, "click");
    await openSite("/documents", language);
    await findTitle(language);
    // Where help with the CV is. Only the checklist above it needs a package.
    await waitFor(() => expect(links("/packages")).toHaveLength(needsPackage ? 1 : 0));
    const review = screen.getByRole("heading", { level: 2, name: text.review });
    const [training, ...others] = links(CARDS);
    expect(others).toEqual([]);
    expect(training).toHaveAccessibleName(CV_TEXT[language].title);
    expect(training.parentElement!.textContent).toContain(CV_TEXT[language].help);
    expect(review.compareDocumentPosition(training) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(pageText().indexOf(DOCS[language].intro)).toBeLessThan(pageText().indexOf(text.review));
    await settle();

    const requests = server.sent.length + server.fetched.length;
    const [upload] = buttons(text.upload);
    expect(upload).toBeDefined();
    fireEvent.click(upload);
    await waitFor(() => expect(textOf(document.body)).toContain(text.notAvailable));
    await settle();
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

  it.each([true, false])("include one in the package menu, with the package: %s", async (canEdit) => {
    signedIn({ canEdit });
    await openSite("/contact", language);
    await waitFor(() => expect(packageMenu()).not.toBeNull());
    fireEvent.keyDown(packageMenu()!, { key: "Enter" });
    // Its place among the services: Navbar.services.test.tsx.
    const locked = { en: "Included in Prepare to Apply", ro: "Inclus în Prepare to Apply" }[language];
    fireEvent.click(await screen.findByRole("menuitem", { name: canEdit ? documents : `${documents}. ${locked}` }));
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
