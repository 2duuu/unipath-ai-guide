/**
 * What a student without the package sees of "My applications" and "Documents", and the links there (APPLY-3b):
 * docs/decisions/0021-applications-and-deadlines.md, 0024-document-checklist.md and 0025-navbar-order-and-profile-panel.md.
 * Everything is real except HTTP and the clock. Saved entries without the package: Applications.view.test.tsx and Documents.view.test.tsx.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { LANGUAGES } from "@/test/comparisonFixtures";
import {
  APPLICATIONS, TEXT, account, addApplication, addDate, buttons, clock, deleteApplicationButton, emptyAccount, findItem, hold, itemButton,
  links, pageHeading, pressAndAnswer, resetClock, signedIn,
} from "@/test/applications";
import { LOCKED, PROFILE, settle } from "@/test/reminders";
import { USER, expectPath, openSite, server, textOf, type Copy } from "@/test/quizResults";

beforeEach(() => clock("2027-01-10T10:00:00Z"));
afterEach(resetClock);

const PACKAGE = "Prepare to Apply";
const LOCK = "svg.lucide-lock";
const main = () => document.querySelector("main")!;

/** Another package, as the checkout and the account page announce it. Nothing is saved. */
const changePackage = (canEdit: boolean) => act(async () => {
  emptyAccount(canEdit);
  window.dispatchEvent(new CustomEvent("packageUpdated"));
});

const PAGES = [
  { path: "/applications", above: ({ nav }: Copy) => nav.myAccount, texts: (copy: Copy) => copy.applications },
  { path: "/documents", above: (copy: Copy) => copy.applications.title, texts: (copy: Copy) => copy.documents },
];
type Page = (typeof PAGES)[number];

/** The page has the link above the heading, the heading, what it is for and one box with the lock, and nothing else. */
function expectLockedPage(copy: Copy, { above, texts }: Page) {
  expect(main().querySelectorAll(LOCK), "locks on the page").toHaveLength(1);
  const toPackages = links("/packages");
  expect(toPackages, "links to the packages").toHaveLength(1);
  expect(toPackages[0]).toHaveAccessibleName(copy.applications.seePackages);
  let box = main().querySelector(LOCK)!.parentElement!;
  while (!box.contains(toPackages[0])) box = box.parentElement!;
  expect(box.querySelector("h1"), "a box of its own around the lock and the link").toBeNull();
  expect(main().contains(box) && box !== main()).toBe(true);
  expect(textOf(box)).toContain(PACKAGE);
  expect(textOf(box)).not.toContain(copy.applications.keepsEntries);

  const rest: string[] = [];
  const walker = document.createTreeWalker(main(), NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    // A status may still say that the last entry was deleted.
    if (!box.contains(walker.currentNode) && !walker.currentNode.parentElement!.closest("[role=status], [aria-hidden=true]")) {
      rest.push(walker.currentNode.textContent!.trim());
    }
  }
  expect(rest.filter(Boolean).join(" ")).toBe([above(copy), texts(copy).title, texts(copy).intro].join(" "));
  expect(["", copy.applications.deleted]).toContain([...main().querySelectorAll("[role=status]")].map(textOf).join(" ").trim());
  expect([...main().querySelectorAll("button, input, select, ul, ol, table, [role=grid], h2, h3")].map(textOf)).toEqual([]);
}

describe.each(LANGUAGES)("without the package and with nothing saved, in %s", (language) => {
  describe.each(PAGES)("the page $path", (page) => {
    /** What only a student with the package has on the empty page. */
    const expectOpen = (copy: Copy) => {
      expect(textOf(main())).toContain(page.path === "/documents" ? copy.documents.noApplications : copy.applications.empty);
      expect(main().querySelectorAll(LOCK)).toHaveLength(0);
      expect(links("/packages")).toEqual([]);
      expect(buttons(TEXT[language].upload)).toHaveLength(page.path === "/documents" ? 1 : 0);
    };

    it("has only its heading, what it is for and a box with a lock", async () => {
      signedIn({ canEdit: false });
      const copy = await openSite(page.path, language);
      await waitFor(() => expectLockedPage(copy, page));
    });

    it("closes and opens when the package changes", async () => {
      signedIn();
      const copy = await openSite(page.path, language);
      await waitFor(() => expectOpen(copy));
      await changePackage(false);
      await waitFor(() => expectLockedPage(copy, page));
      await changePackage(true);
      await waitFor(() => expectOpen(copy));
    });
  });

  it("the page /documents is locked for a student who has only a date without an application", async () => {
    signedIn({ canEdit: false });
    addDate("Synthetic exam", "2027-01-20");
    const copy = await openSite("/documents", language);
    await waitFor(() => expectLockedPage(copy, PAGES[1]));
  });

  it.each(["date", "application"])("the page /applications is locked after the last %s is deleted, and keeps the focus", async (last) => {
    signedIn({ canEdit: false });
    const application = last === "application" ? addApplication() : null;
    addDate("Synthetic exam", "2027-01-20", { application_id: application?.id ?? null });
    const copy = await openSite("/applications", language);
    await findItem(language, "Synthetic exam");
    expect(main().querySelectorAll(LOCK)).toHaveLength(1);
    expect(textOf(main())).toContain(copy.applications.keepsEntries);
    const button = application ? deleteApplicationButton(language, application) : itemButton(language, "Synthetic exam", "delete");
    button.focus();
    await pressAndAnswer(language, button, "yes");
    await waitFor(() => expect(account.dates).toEqual([]));
    await waitFor(() => expectLockedPage(copy, PAGES[0]));
    expect(main(), "the focus is still on the page").toContainElement(document.activeElement as HTMLElement);
  });
});

describe.each(LANGUAGES)("the links to the applications in %s", (language) => {
  const { title } = TEXT[language];
  const PLACES = [
    { place: "the profile panel", open: async () => {
      await openSite("/contact", language);
      fireEvent.click((await screen.findAllByRole("button", { name: new RegExp(`^${PROFILE[language]}: ${USER.username}`) }))[0]);
      await screen.findByRole("dialog");
    }, link: () => within(screen.getByRole("dialog")).getAllByRole("link")[0] },
    { place: "the side of the account page", open: async () => {
      await openSite("/account", language);
      await waitFor(() => expect(links("/applications")).toHaveLength(1));
    }, link: () => links("/applications")[0] },
  ];

  describe.each(PLACES)("in $place", ({ open, link }) => {
    const expectLink = (isLocked: boolean) => {
      expect(link()).toHaveAttribute("href", "/applications");
      expect(link()).toHaveAccessibleName(isLocked ? LOCKED[language] : title);
      expect(link().querySelectorAll(LOCK)).toHaveLength(isLocked ? 1 : 0);
      expect(link().textContent!.includes(PACKAGE), "shows the package").toBe(isLocked);
    };

    it("has the lock and the package, and still leads to the heading of the page", async () => {
      signedIn({ canEdit: false });
      await open();
      await waitFor(() => expectLink(true));
      fireEvent.click(link());
      await expectPath("/applications");
      const heading = await pageHeading(language);
      await waitFor(() => expect(heading).toHaveFocus());
    });

    it("has no lock while the entries load, and gets it after that", async () => {
      signedIn({ canEdit: false });
      const release = hold(`GET ${APPLICATIONS}`);
      await open();
      await settle();
      expectLink(false);
      await release();
      await waitFor(() => expectLink(true));
    });

    it("has no lock after loading them failed", async () => {
      signedIn({ canEdit: false });
      server.failures[`GET ${APPLICATIONS}`] = { status: 500 };
      await open();
      await waitFor(() => expect(server.requests(APPLICATIONS, "GET")).not.toEqual([]));
      await settle();
      expectLink(false);
    });

    it("follows a change of the package", async () => {
      signedIn();
      await open();
      await settle();
      expectLink(false);
      await changePackage(false);
      await waitFor(() => expectLink(true));
      await changePackage(true);
      await waitFor(() => expectLink(false));
    });
  });
});
