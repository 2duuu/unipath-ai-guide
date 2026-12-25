/**
 * Who sees what on "My applications", the month view and the way to the page
 * (docs/decisions/0021-applications-and-deadlines.md, "Page /applications"). Everything is real except HTTP and the clock.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { LANGUAGES } from "@/test/comparisonFixtures";
import {
  APPLICATIONS, TEXT, account, addApplication, addDate, announced, buttons, clock, deleteApplicationButton, emptyAccount, findItem,
  groups, itemButton, links, loose, mentions, onPage, openPage, pageHeading, pageText, pressAndAnswer, resetClock, signedIn,
} from "@/test/applications";
import { LOCKED, findBell } from "@/test/reminders";
import { WAYS, address, authenticate, expectPath, openSite, server, signOut, textOf } from "@/test/quizResults";

beforeEach(() => clock("2027-01-10T10:00:00Z"));
afterEach(resetClock);

describe.each(LANGUAGES)("access to the page in %s", (language) => {
  const text = TEXT[language];

  it.each(WAYS)("explains itself to a signed-out student and comes back after %s", async (way) => {
    const copy = await openPage(language);
    expect(server.requests(APPLICATIONS)).toEqual([]);
    expect(buttons(text.addApplication).concat(buttons(text.addDate))).toEqual([]);
    // More than the title and the link.
    const [link] = links("/login");
    expect(link).toBeDefined();
    expect(pageText().replace(text.title, "").replace(textOf(link), "").trim().length).toBeGreaterThan(30);
    fireEvent.click(link);
    await expectPath("/login");
    emptyAccount();
    addDate("Synthetic exam", "2027-01-20");
    await authenticate(copy, way);
    await expectPath("/applications");
    await pageHeading(language);
    await findItem(language, "Synthetic exam");
    expect(address()).toBe("/applications");
  });

  it("explains the package to a student without it, who has no entries", async () => {
    signedIn({ canEdit: false });
    await openPage(language);
    await waitFor(() => expect(links("/packages")).not.toEqual([]));
    expect(buttons(text.addApplication).concat(buttons(text.addDate))).toEqual([]);
  });

  it("shows existing entries without the package, which can only be deleted", async () => {
    signedIn({ canEdit: false });
    const application = addApplication({ program_name: "Synthetic Robotics" });
    addDate("Synthetic exam", "2027-01-20", { application_id: application.id });
    addDate("Synthetic visit", "2027-01-22");
    await openPage(language);
    const exam = await findItem(language, "Synthetic exam");
    expect(links("/packages")).not.toEqual([]);
    expect(document.querySelectorAll("main svg.lucide-lock")).toHaveLength(1);
    expect(buttons(text.addApplication).concat(buttons(text.addDate), buttons(loose(language, "edit")))).toEqual([]);
    expect([...exam.querySelectorAll("input, [role=checkbox], [role=switch]")]).toEqual([]);
    expect(buttons(loose(language, "done")).filter((button) => exam.contains(button))).toEqual([]);

    fireEvent.click(itemButton(language, "Synthetic visit", "delete"));
    const dialog = screen.queryByRole("alertdialog") ?? screen.queryByRole("dialog");
    if (dialog) fireEvent.click([...dialog.querySelectorAll("button")].find((each) => loose(language, "yes").test(textOf(each)))!);
    await waitFor(() => expect(mentions("Synthetic visit")).toEqual([]));
    await pressAndAnswer(language, deleteApplicationButton(language, application), "yes");
    await waitFor(() => expect(account.applications).toEqual([]));
    await waitFor(() => expect(mentions("Synthetic exam")).toEqual([]));
  });

  it("explains how to start while there are no dates", async () => {
    signedIn();
    await openPage(language);
    await waitFor(() => expect(buttons(text.addDate)).not.toEqual([]));
    expect(buttons(text.addApplication)).not.toEqual([]);
    expect(groups(language)).toEqual([]);
    const sentences = () => [...document.querySelectorAll("p")].filter(onPage).map(textOf).filter((each) => each.length > 20);
    const empty = sentences();
    addDate("Synthetic exam", "2027-01-20");
    cleanup();
    await openPage(language);
    await findItem(language, "Synthetic exam");
    const filled = sentences();
    expect(empty.filter((each) => !filled.includes(each)), "an explanation that only the empty page has").not.toEqual([]);
  });

  it("does not claim that there is nothing when loading fails, and tries again", async () => {
    signedIn();
    addDate("Synthetic exam", "2027-01-20");
    server.failures[`GET ${APPLICATIONS}`] = { status: 500 };
    await openPage(language);
    await waitFor(() => expect(announced()).not.toBe(""));
    expect(announced()).not.toContain("Synthetic detail");
    delete server.failures[`GET ${APPLICATIONS}`];
    const [again] = buttons(loose(language, "retry"));
    expect(again).toBeDefined();
    fireEvent.click(again);
    await findItem(language, "Synthetic exam");
  });
});

describe.each(LANGUAGES)("the month view in %s", (language) => {
  const text = TEXT[language];
  const isMonth = (name: string) => waitFor(() => {
    const found = [...document.querySelectorAll("body *")].filter(onPage).filter((each) => textOf(each).toLowerCase() === name.toLowerCase());
    expect(found, `the title "${name}"`).not.toEqual([]);
  });
  /** The button of a day in the middle of the month, outside the list. */
  const day = (number: number) => {
    const found = [...screen.queryAllByRole("button"), ...screen.queryAllByRole("gridcell")].filter((each) =>
      each.tagName === "BUTTON" && onPage(each) && !each.closest("li, [role=listitem]")
      && new RegExp(`(?<!\\d)${number}(?!\\d)`).test(each.getAttribute("aria-label") ?? textOf(each)));
    expect(found, `a button for day ${number}`).toHaveLength(1);
    return found[0] as HTMLButtonElement;
  };
  const press = (button: HTMLElement) => {
    button.focus();
    expect(button).toHaveFocus();
    fireEvent.click(button);
  };
  const only = (found: HTMLElement[]) => {
    expect(found).toHaveLength(1);
    return found[0];
  };

  beforeEach(async () => {
    signedIn();
    addDate("Synthetic form", "2027-01-12");
    addDate("Synthetic exam", "2027-01-20");
    addDate("Synthetic visit", "2027-01-20", { time: "14:00" });
  });

  it("goes to the previous and next month and back to today, and keeps the focus", async () => {
    await openPage(language);
    await isMonth(text.months.january2027);
    press(only(buttons(loose(language, "next"))));
    await isMonth(text.months.february2027);
    expect(document.body).not.toHaveFocus();
    for (let times = 0; times < 3; times++) press(only(buttons(loose(language, "previous"))));
    await isMonth(text.months.november2026);
    expect(document.body).not.toHaveFocus();
    press(only(buttons(text.today)));
    await isMonth(text.months.january2027);
  });

  it("says which days have dates, not by color alone", async () => {
    await openPage(language);
    await isMonth(text.months.january2027);
    // The same weekday a week later has no dates. Apart from the number, both would have the same name.
    const name = (number: number) => {
      const button = day(number);
      return (button.getAttribute("aria-label") ?? textOf(button)).replace(new RegExp(`(?<!\\d)${number}(?!\\d)`), "#");
    };
    expect(name(20)).not.toBe(name(27));
    expect(name(13)).toBe(name(27));
  });

  it("lists the dates of the chosen day", async () => {
    await openPage(language);
    await isMonth(text.months.january2027);
    const titles = ["Synthetic form", "Synthetic exam", "Synthetic visit"];
    const counts = () => titles.map((title) => mentions(title).length);
    press(day(27));
    await act(async () => {});
    const without = counts();
    /** The titles that the page shows more often than for a day without dates. */
    const chosen = () => titles.filter((_, index) => counts()[index] > without[index]);
    press(day(20));
    await waitFor(() => expect(chosen()).toEqual(["Synthetic exam", "Synthetic visit"]));
    press(day(12));
    await waitFor(() => expect(chosen()).toEqual(["Synthetic form"]));
  });
});

describe.each(LANGUAGES)("documents in %s", (language) => {
  const text = TEXT[language];

  it("are not on this page", async () => {
    signedIn();
    addDate("Synthetic exam", "2027-01-20");
    await openPage(language);
    await findItem(language, "Synthetic exam");
    expect(screen.queryByRole("heading", { name: text.review })).toBeNull();
    expect(buttons(text.upload)).toEqual([]);
    expect(pageText()).not.toContain(text.notAvailable);
  });
});

describe.each(LANGUAGES)("the way to the page in %s", (language) => {
  const { title } = TEXT[language];
  const headerLinks = () => screen.queryAllByRole("link", { name: title }).filter((link) => !onPage(link));
  const [pageLinksTo, backLinks] = ["/applications", "/account"].map((path) => () => links(path));

  it.each([true, false])("is in the list of the profile, after the profile itself, with the package: %s", async (canEdit) => {
    signedIn({ canEdit });
    const copy = await openSite("/account", language);
    await waitFor(() => expect(pageLinksTo()).toHaveLength(1));
    const [link] = pageLinksTo();
    await waitFor(() => expect(link).toHaveAccessibleName(canEdit ? title : LOCKED[language]));
    const list = [...link.closest("nav, aside, ul")!.querySelectorAll("a, button")];
    expect(textOf(list[list.indexOf(link) - 1])).toBe(copy.account.sidebar.profile);
    fireEvent.click(link);
    await expectPath("/applications");
    await pageHeading(language);
  });

  it.each([true, false])("leads back to the profile from above the heading, with the package: %s", async (canEdit) => {
    signedIn({ canEdit });
    const copy = await openPage(language);
    await waitFor(() => expect(backLinks()).toHaveLength(1));
    const [back] = backLinks();
    expect(back).toHaveAccessibleName(copy.nav.myAccount);
    expect(back.compareDocumentPosition(await pageHeading(language)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(back);
    await expectPath("/account");
    await waitFor(() => expect(pageLinksTo()).toHaveLength(1));
  });

  it("has no link back for a signed-out student, also after signing out there", async () => {
    signedIn();
    await openPage(language);
    await waitFor(() => expect(backLinks()).toHaveLength(1));
    act(() => signOut());
    await waitFor(() => expect(links("/login")).not.toEqual([]));
    expect(backLinks()).toEqual([]);
  });

  it("is in the mobile menu among the services, but not in the header itself", async () => {
    signedIn();
    const copy = await openSite("/contact", language);
    await findBell(language, 0); // the account is known
    expect(headerLinks()).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: copy.nav.toggleMenu }));
    // The menu is open: it has the page once (0026), but no link to the account, which is in the profile panel.
    await waitFor(() => expect(headerLinks()).toHaveLength(1));
    expect(document.querySelector("nav a[href='/account']")).toBeNull();
    fireEvent.click(headerLinks()[0]);
    await expectPath("/applications");
    await pageHeading(language);
  });

  it("is in the package menu", async () => {
    signedIn();
    const copy = await openSite("/contact", language);
    const menu = await waitFor(() => {
      const found = document.querySelector<HTMLElement>("nav [aria-haspopup=menu]");
      expect(found).not.toBeNull();
      return found!;
    });
    fireEvent.keyDown(menu, { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: title }));
    await expectPath("/applications");
    await pageHeading(language);
  });
});
