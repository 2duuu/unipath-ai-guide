/**
 * What the page "Documents" forgets at sign-out (docs/decisions/0024-document-checklist.md, "Privacy"). Everything is real except HTTP.
 */
import { describe, expect, it } from "vitest";
import { act, fireEvent, waitFor } from "@testing-library/react";
import {
  APPLICATIONS, DOCUMENTS, account, addApplication, addDocument, emptyAccount, hold, links, pageText, signedIn,
} from "@/test/applications";
import {
  expectNames, field, findHeading, openAdd, openDocuments, openEdit, setStatus, shownNames, submit, type,
} from "@/test/documents";
import { alerts, settle } from "@/test/reminders";
import { authenticate, expectPath, server, signOut, type Copy } from "@/test/quizResults";

const OTHER = { id: 8, username: "another", email: "another@example.com", name: "Another", is_verified: false };
const OWN = ["Synthetic Robotics", "Private synthetic document", "Private synthetic note", "Half typed name"];
const THEIRS = "Document of another";

const expectForgotten = () => {
  const typed = [...document.querySelectorAll<HTMLInputElement>("input, textarea, select")].map((control) => control.value).join(" ");
  for (const each of OWN) {
    expect(pageText(), each).not.toContain(each);
    expect(document.body.innerHTML, each).not.toContain(each);
    expect(typed, each).not.toContain(each);
  }
};
const fillAccount = () => addDocument(addApplication({ program_name: OWN[0] }), OWN[1], { note: OWN[2], due_date: "2030-01-20" });
/** Another student signs in through the page, without a reload. */
async function signInAsOther(copy: Copy) {
  server.replies["/api/auth/login"] = { access_token: "another-token", refresh_token: "another-refresh", token_type: "bearer", user: OTHER };
  fireEvent.click(await waitFor(() => {
    expect(links("/login")).not.toEqual([]);
    return links("/login")[0];
  }));
  await expectPath("/login");
  await authenticate(copy, "login");
  await expectPath("/documents");
  await findHeading("en");
}
const otherAccount = () => {
  emptyAccount();
  addDocument(addApplication({ program_name: "Synthetic History" }), THEIRS);
};
const leave = async () => {
  act(() => signOut());
  await waitFor(() => expect(links("/login")).not.toEqual([]));
  expectForgotten();
  otherAccount();
};

describe("signing out on the page for documents", () => {
  it("forgets the documents and what was typed, also for the next student", async () => {
    signedIn();
    fillAccount();
    const copy = await openDocuments("en");
    await expectNames(OWN[1]);
    await openAdd("en");
    type(field("en", "another"), OWN[3]);
    await leave();
    const release = hold(`GET ${APPLICATIONS}`);
    await signInAsOther(copy);
    expectForgotten(); // while the new documents load
    await release();
    await expectNames(THEIRS);
    expectForgotten();
    await openAdd("en");
    expect(field("en", "another")).toHaveValue("");
  });

  it("ignores documents that arrive after it, also when another student has signed in", async () => {
    signedIn();
    fillAccount();
    const release = hold(`GET ${APPLICATIONS}`);
    const copy = await openDocuments("en");
    await waitFor(() => expect(server.requests(APPLICATIONS, "GET")).not.toEqual([]));
    await leave();
    await signInAsOther(copy);
    await expectNames(THEIRS);
    await release();
    await settle();
    expectForgotten();
    expect(shownNames()).toEqual([THEIRS]);
  });

  it("ignores the answer to new documents that arrives after it", async () => {
    signedIn();
    addApplication({ program_name: OWN[0] });
    const copy = await openDocuments("en");
    await openAdd("en");
    type(field("en", "another"), OWN[1]);
    const release = hold(`POST ${DOCUMENTS}`);
    submit("en");
    await waitFor(() => expect(server.requests(DOCUMENTS, "POST")).toHaveLength(1));
    await leave();
    await signInAsOther(copy);
    await expectNames(THEIRS);
    await release();
    await settle();
    expectForgotten();
    expect(shownNames()).toEqual([THEIRS]);
    expect(account.documents).toHaveLength(1);
  });

  it.each(["a changed document", "a status", "a status that fails"])("ignores the answer to %s that arrives after it", async (change) => {
    signedIn();
    const { id } = fillAccount();
    const copy = await openDocuments("en");
    await expectNames(OWN[1]);
    const path = `${DOCUMENTS}/${id}`;
    if (change === "a status that fails") server.failures[`PUT ${path}`] = { status: 500 };
    const release = hold(`PUT ${path}`);
    // A held answer waits only if the request succeeds, so a failure waits here.
    let fail = () => {};
    if (server.failures[`PUT ${path}`]) server.replies[`PUT ${path}`] = new Promise<void>((resolve) => { fail = resolve; });
    if (change === "a changed document") {
      await openEdit("en", OWN[1]);
      type(field("en", "note"), OWN[2]);
      submit("en");
    } else setStatus("en", OWN[1], "ready");
    await waitFor(() => expect(server.requests(path, "PUT")).toHaveLength(1));
    await leave();
    await signInAsOther(copy);
    await expectNames(THEIRS);
    fail();
    await release();
    await settle();
    expectForgotten();
    expect(shownNames()).toEqual([THEIRS]);
    expect(alerts()).toBe("");
  });
});
