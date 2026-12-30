/**
 * The order of the header, the profile button with its panel, and the mobile menu
 * (docs/decisions/0025-navbar-order-and-profile-panel.md, for the services 0026-one-list-of-services.md). Everything is real except HTTP and the clock.
 * The reminders in the panel: Applications.reminders.test.tsx. Widths and what is visible: e2e/navbar.spec.ts.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { LANGUAGES } from "@/test/comparisonFixtures";
import { APPLICATIONS, TEXT, addDate, clock, hold, pageHeading, resetClock, signedIn } from "@/test/applications";
import { LOCKED, PROFILE, REMINDERS, expectBell, expectProfileOnly, findBell, settle } from "@/test/reminders";
import { USER, expectPath, openSite, reload, server, signOut, textOf, type Copy } from "@/test/quizResults";

beforeEach(() => clock("2027-01-10T10:00:00Z"));
afterEach(resetClock);

const header = () => document.querySelector("nav")!;
/** Its links and buttons in the order of the keyboard. A button inside a link has a test of its own. */
const controls = () => [...header().querySelectorAll<HTMLElement>("a, button")].filter((each) => !each.parentElement!.closest("a, button"));
const LOGO = "Uni Hub"; // in two colours
const nameOf = (element: Element) => element.getAttribute("aria-label") ?? textOf(element);
/** There may be one of each for wide and for narrow screens. */
const names = (elements: Element[]) => [...new Set(elements.map(nameOf))];

const middle = ({ nav }: Copy) => [nav.home, nav.howItWorks, nav.packages, nav.universities, nav.contact];
const SWITCH = ["English", "Română"];
const VISITORS = [
  { visitor: "with the package", arrive: () => signedIn(), tier: () => "Prepare to Apply" },
  { visitor: "without the package", arrive: () => signedIn({ canEdit: false }), tier: ({ common }: Copy) => common.free },
];

/** Opens the mobile menu and returns what it adds to the header. */
async function openMenu(copy: Copy) {
  const before = new Set(controls());
  fireEvent.click(screen.getByRole("button", { name: copy.nav.toggleMenu }));
  return waitFor(() => {
    const added = controls().filter((each) => !before.has(each));
    expect(added).not.toEqual([]);
    return added;
  });
}

describe.each(LANGUAGES)("the header in %s", (language) => {
  const profile = `${PROFILE[language]}: ${USER.username}`;

  it.each(VISITORS)("has quiz, language, package and profile in this order for a student $visitor", async ({ visitor, arrive, tier }) => {
    arrive();
    const copy = await openSite("/contact", language);
    const button = visitor === "with the package" ? `${profile}. ${REMINDERS[language].names[0]}` : profile;
    await waitFor(() => expect(names(controls())).toEqual([
      LOGO, ...middle(copy), copy.nav.startQuiz, ...SWITCH, tier(copy), button, copy.nav.toggleMenu,
    ]));
  });

  it("has quiz, language and sign-in in this order for a signed-out student", async () => {
    const copy = await openSite("/contact", language);
    await settle();
    expect(names(controls())).toEqual([LOGO, ...middle(copy), copy.nav.startQuiz, ...SWITCH, copy.nav.logIn, copy.nav.toggleMenu]);
  });

  it.each(VISITORS)("has everything else in the mobile menu for a student $visitor", async ({ arrive, tier }) => {
    arrive();
    const copy = await openSite("/contact", language);
    await waitFor(() => expect(header().querySelector("[aria-haspopup=menu]")).not.toBeNull()); // the package is known
    const menu = await openMenu(copy);
    // The profile stays beside the menu and is not in it. The services come last (0026); their names are in Navbar.services.test.tsx.
    const services = ["/quiz", "/compare", "/cost-calculator", "/applications", "/documents", "/cv-and-letter-training"];
    expect(names(menu.slice(0, -services.length))).toEqual([...middle(copy), copy.nav.startQuiz, ...SWITCH, tier(copy)]);
    expect(menu.slice(-services.length).map((each) => each.getAttribute("href"))).toEqual(services);
    expect(within(header()).getAllByRole("button", { name: new RegExp(`^${profile}`) })).not.toEqual([]);
    expect(header().querySelector("a[href='/account']")).toBeNull();
  });

  it("has everything else in the mobile menu for a signed-out student", async () => {
    const copy = await openSite("/contact", language);
    expect(names(await openMenu(copy))).toEqual([...middle(copy), copy.nav.startQuiz, ...SWITCH, copy.nav.logIn]);
  });

  it.each([true, false])("closes the mobile menu with every link in it, signed in: %s", async (isSignedIn) => {
    if (isSignedIn) signedIn();
    let left = 1;
    for (let index = 0; index < left; index++) {
      const copy = await reload("/contact", language);
      if (isSignedIn) await waitFor(() => expect(header().querySelector("[aria-haspopup=menu]")).not.toBeNull());
      const links = (await openMenu(copy)).filter((each) => each instanceof HTMLAnchorElement) as HTMLAnchorElement[];
      left = links.length;
      const { pathname } = links[index];
      fireEvent.click(links[index]);
      await expectPath(pathname);
      // The page to sign in has no header.
      expect(screen.queryByRole("button", { name: copy.nav.toggleMenu, expanded: true }), pathname).toBeNull();
    }
    expect(left).toBe(isSignedIn ? 13 : 7);
  });

  it.each([true, false])("has no button inside a link, also in the menu, signed in: %s", async (isSignedIn) => {
    if (isSignedIn) signedIn();
    const copy = await openSite("/contact", language);
    if (isSignedIn) await waitFor(() => expect(header().querySelector("[aria-haspopup=menu]")).not.toBeNull());
    await openMenu(copy);
    expect([...header().querySelectorAll("a button, a a, button a, button button")].map(nameOf)).toEqual([]);
  });
});

describe.each(LANGUAGES)("the profile in %s", (language) => {
  const { title } = TEXT[language];
  const profile = `${PROFILE[language]}: ${USER.username}`;
  const panelName = (canEdit: boolean) => (canEdit ? REMINDERS[language].title : PROFILE[language]);
  async function openProfile(canEdit: boolean) {
    const button = canEdit ? await findBell(language, 1) : (await screen.findAllByRole("button", { name: profile }))[0];
    button.focus();
    fireEvent.click(button);
    return screen.findByRole("dialog", { name: panelName(canEdit) });
  }
  const arrive = (canEdit: boolean) => {
    signedIn({ canEdit });
    addDate("Synthetic exam", "2027-01-12");
  };
  const expectClosed = () => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

  it.each(["/", "/how-it-works", "/quiz", "/packages", "/packages/checkout?package=application_prep&from=free", "/universities", "/compare",
    "/contact", "/account", "/applications", "/documents"])("is in the header of %s without the package", async (path) => {
    arrive(false);
    await openSite(path, language);
    const [button] = await screen.findAllByRole("button", { name: profile });
    expect(header()).toContainElement(button);
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(button.querySelector("svg"), "the icon").not.toBeNull();
    expect(textOf(button)).toContain(USER.username);
  });

  it("shows the username with reminders too", async () => {
    arrive(true);
    await openSite("/contact", language);
    const button = await findBell(language, 1);
    expect(button.querySelector("svg"), "the icon").not.toBeNull();
    expect(textOf(button)).toContain(USER.username);
  });

  it("is not there for a signed-out student", async () => {
    await openSite("/contact", language);
    await settle();
    expect(screen.queryAllByRole("button", { name: new RegExp(`^${PROFILE[language]}`) })).toEqual([]);
    arrive(false);
    await reload("/contact", language);
    await screen.findAllByRole("button", { name: profile });
  });

  it("has the reminders first in its panel, and the link to the profile last", async () => {
    arrive(true);
    await openSite("/contact", language);
    const panel = await openProfile(true);
    const { remindMe, onlyHere, title: heading } = REMINDERS[language];
    const text = textOf(panel);
    const places = [heading, "Synthetic exam", remindMe, title, onlyHere, PROFILE[language]].map((each) => text.indexOf(each));
    expect(places).not.toContain(-1);
    expect(places).toEqual([...places].sort((a, b) => a - b));
    expect(text.endsWith(PROFILE[language]), "the profile is last").toBe(true);
    const links = within(panel).getAllByRole<HTMLAnchorElement>("link");
    expect(links.map((link) => [textOf(link), link.pathname])).toEqual([[title, "/applications"], [PROFILE[language], "/account"]]);
  });

  it("has only the two links in its panel without the package", async () => {
    arrive(false);
    await openSite("/contact", language);
    await expectProfileOnly(language, "locked");
    const links = within(await openProfile(false)).getAllByRole<HTMLAnchorElement>("link");
    expect(links.map(({ pathname }) => pathname)).toEqual(["/applications", "/account"]);
  });

  describe.each([true, false])("with the package: %s", (canEdit) => {
    const toApplications = canEdit ? title : LOCKED[language];

    it.each(["/contact", "/applications"])("leads from %s to the heading of the applications, and closes", async (path) => {
      arrive(canEdit);
      await openSite(path, language);
      fireEvent.click(await within(await openProfile(canEdit)).findByRole("link", { name: toApplications }));
      await expectPath("/applications");
      await expectClosed();
      const heading = await pageHeading(language);
      await waitFor(() => expect(heading).toHaveFocus());
    });

    it.each(["/contact", "/account"])("leads from %s to the account, and closes", async (path) => {
      arrive(canEdit);
      await openSite(path, language);
      fireEvent.click(within(await openProfile(canEdit)).getByRole("link", { name: PROFILE[language] }));
      await expectPath("/account");
      await expectClosed();
    });

    it.each([["/applications", toApplications], ["/account", PROFILE[language]]])("closes the mobile menu too, on the open page %s", async (path, name) => {
      arrive(canEdit);
      const copy = await openSite(path, language);
      await openMenu(copy);
      fireEvent.click(await within(await openProfile(canEdit)).findByRole("link", { name }));
      await expectClosed();
      // The menu would cover the page.
      expect(screen.getByRole("button", { name: copy.nav.toggleMenu })).toHaveAttribute("aria-expanded", "false");
    });

    it.each(["the button", "the last link"])("closes with Escape from %s, and focus is on the button", async (from) => {
      arrive(canEdit);
      await openSite("/contact", language);
      const panel = await openProfile(canEdit);
      const button = () => screen.getAllByRole("button", { name: new RegExp(`^${profile}`), hidden: true })[0];
      expect(button()).toHaveAttribute("aria-expanded", "true");
      act(() => (from === "the button" ? button() : within(panel).getByRole("link", { name: PROFILE[language] })).focus());
      fireEvent.keyDown(document.activeElement!, { key: "Escape", code: "Escape" });
      await expectClosed();
      await waitFor(() => expect(button()).toHaveFocus());
      expect(button()).toHaveAttribute("aria-expanded", "false");
    });

    it("is gone at sign-out, with its open panel", async () => {
      arrive(canEdit);
      const copy = await openSite("/contact", language);
      await openProfile(canEdit);
      act(() => signOut());
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(screen.queryAllByRole("button", { name: new RegExp(`^${PROFILE[language]}`), hidden: true })).toEqual([]);
      for (const text of [USER.username, "Synthetic exam"]) expect(document.body.textContent).not.toContain(text);
      expect(screen.getAllByRole("link", { name: copy.nav.logIn })).not.toEqual([]);
    });
  });

  it("does not lose the focus in the open panel when the reminders arrive", async () => {
    arrive(true);
    const release = hold(`GET ${APPLICATIONS}`);
    await openSite("/contact", language);
    act(() => within(document.body).getAllByRole("button", { name: profile })[0].focus());
    await openProfile(false);
    await waitFor(() => expect(screen.getByRole("dialog")).toContainElement(document.activeElement as HTMLElement));
    await release();
    await waitFor(() => expectBell(language, 1));
    const panel = screen.queryByRole("dialog");
    if (panel) expect(panel).toHaveAccessibleName(REMINDERS[language].title);
    expect(document.body, "focus is lost").not.toHaveFocus();
  });
});
