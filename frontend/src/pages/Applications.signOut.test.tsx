/**
 * What is forgotten at sign-out (docs/decisions/0021-applications-and-deadlines.md, "Privacy"). Everything is real except HTTP.
 */
import { describe, expect, it } from "vitest";
import { act, fireEvent, waitFor } from "@testing-library/react";
import { authenticate, expectPath, openSite, server, signOut } from "@/test/quizResults";
import {
  APPLICATIONS, DATES, account, addApplication, addDate, emptyAccount, field, fill, findItem, hold, links, mentions, openForm, openPage,
  pageHeading, pageText, signedIn, submitButton,
} from "@/test/applications";

const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 20))));

describe("signing out", () => {
  const OTHER = { id: 8, username: "another", email: "another@example.com", name: "Another", is_verified: false };
  const OWN = ["Synthetic Robotics", "Synthetic exam", "Private synthetic note", "Half typed title"];
  const expectForgotten = () => {
    for (const each of OWN) {
      expect(pageText(), each).not.toContain(each);
      expect([...document.querySelectorAll("input, textarea")].map((control) => (control as HTMLInputElement).value), each).not.toContain(each);
      expect(textOfChoices(), each).not.toContain(each);
    }
  };
  const textOfChoices = () => [...document.querySelectorAll("option")].map(({ textContent }) => textContent).join(" ");
  /** Another student signs in through the page, without a reload. */
  const signInAsOther = async (copy: Awaited<ReturnType<typeof openSite>>) => {
    server.replies["/api/auth/login"] = { access_token: "another-token", refresh_token: "another-refresh", token_type: "bearer", user: OTHER };
    fireEvent.click(await waitFor(() => {
      expect(links("/login")).not.toEqual([]);
      return links("/login")[0];
    }));
    await expectPath("/login");
    await authenticate(copy, "login");
    await expectPath("/applications");
    await pageHeading("en");
  };
  const fillAccount = () => {
    const { id } = addApplication({ program_name: OWN[0] });
    addDate(OWN[1], "2030-01-20", { application_id: id, note: OWN[2] });
  };

  it("forgets the entries and what was typed, also for the next student", async () => {
    signedIn();
    fillAccount();
    const copy = await openPage("en");
    await findItem("en", OWN[1]);
    await openForm("en", "date");
    fill("en", { title: OWN[3] });
    act(() => signOut());
    await waitFor(() => expect(links("/login")).not.toEqual([]));
    expectForgotten();

    emptyAccount();
    addDate("Visit of another", "2030-02-20");
    const release = hold(`GET ${APPLICATIONS}`);
    await signInAsOther(copy);
    expectForgotten(); // while the new entries load
    await release();
    await findItem("en", "Visit of another");
    expectForgotten();
    await openForm("en", "date");
    expect(field("en", "title")).toHaveValue("");
    expectForgotten();
  });

  it("ignores entries that arrive after it, also when another student has signed in", async () => {
    signedIn();
    fillAccount();
    const release = hold(`GET ${APPLICATIONS}`);
    const copy = await openPage("en");
    await waitFor(() => expect(server.requests(APPLICATIONS, "GET")).toHaveLength(1));
    act(() => signOut());
    emptyAccount();
    addDate("Visit of another", "2030-02-20");
    await signInAsOther(copy);
    await findItem("en", "Visit of another");
    await release();
    await settle();
    expectForgotten();
    expect(mentions("Visit of another")).not.toEqual([]);
  });

  it("ignores the answer to a new date that arrives after it", async () => {
    signedIn();
    const copy = await openPage("en");
    await openForm("en", "date");
    fill("en", { title: OWN[1], date: "2030-01-20", note: OWN[2] });
    const release = hold(`POST ${DATES}`);
    fireEvent.click(submitButton("en", "date"));
    await waitFor(() => expect(server.requests(DATES, "POST")).toHaveLength(1));
    act(() => signOut());
    await waitFor(() => expect(links("/login")).not.toEqual([]));
    emptyAccount();
    addDate("Visit of another", "2030-02-20");
    await signInAsOther(copy);
    await findItem("en", "Visit of another");
    await release();
    await settle();
    expectForgotten();
    expect(account.dates.map(({ title }) => title)).toEqual(["Visit of another"]);
  });
});
