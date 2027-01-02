/** Choosing universities to compare in the universities list (docs/contracts.md, "Comparison page"). */
import { describe, expect, it } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { address, comparedAtOnce, comparison, openSite, stored } from "@/test/quizResults";
import { student } from "@/test/services";
import { LANGUAGES, UNIVERSITIES, type University } from "@/test/comparisonFixtures";

const [NORTH, SMALL, TEI, SOUTH, BARE] = UNIVERSITIES;

describe.each(LANGUAGES)("the universities list in %s", (language) => {
  const { ui, named, limitMessage, expectSelected } = comparison(language);
  const button = (action: "add" | "remove", university: University) => screen.getByRole("button", { name: named(action, university) });
  const add = (...universities: University[]) => universities.forEach((university) => fireEvent.click(button("add", university)));
  const link = (count: number) => screen.queryByRole("link", { name: `${ui.compareUniversities} (${count} ${ui.of} ${comparedAtOnce()})` });
  const expectAdded = (...universities: University[]) => {
    for (const university of UNIVERSITIES) {
      const isAdded = universities.includes(university);
      expect(button(isAdded ? "remove" : "add", university)).toBeEnabled();
      expect(screen.queryByRole("button", { name: named(isAdded ? "add" : "remove", university) })).not.toBeInTheDocument();
    }
    expect(link(universities.length)).toHaveAttribute("href", "/compare?tab=universities");
  };
  const openList = async () => {
    const copy = await openSite("/universities", language);
    await screen.findByRole("heading", { name: NORTH.name });
    return copy;
  };

  it("adds and removes universities and leads to their comparison", async () => {
    const copy = await openList();
    const writes = stored.length;
    expect(screen.queryByRole("link", { name: new RegExp(ui.compareUniversities) })).not.toBeInTheDocument();
    add(TEI, NORTH);
    expectAdded(TEI, NORTH);
    fireEvent.click(button("remove", TEI));
    expectAdded(NORTH);
    add(TEI);

    // A search that hides them does not change the selection.
    const search = screen.getByRole("textbox", { name: copy.universities.searchLabel });
    fireEvent.change(search, { target: { value: BARE.name } });
    expect(screen.queryByRole("heading", { name: NORTH.name })).not.toBeInTheDocument();
    expect(link(2)).toBeInTheDocument();

    fireEvent.click(link(2)!);
    await screen.findByRole("heading", { level: 1, name: ui.heading });
    expect(address()).toBe("/compare?tab=universities");
    await waitFor(() => expectSelected(NORTH, TEI));
    expect(stored.slice(writes)).toEqual([]);
  });

  it("explains the limit and changes nothing until the student chooses", async () => {
    student("application_prep");
    await openList();
    add(NORTH, SMALL, TEI, SOUTH);
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(limitMessage("universities"));
    expectAdded(NORTH, SMALL, TEI);
    fireEvent.click(within(alert).getByRole("button", { name: ui.keep }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expectAdded(NORTH, SMALL, TEI);
    expect(document.body).not.toHaveFocus();
  });

  it("does not lose the focus when a search hid the card of the fourth", async () => {
    student("application_prep");
    const copy = await openList();
    add(NORTH, SMALL, TEI, SOUTH);
    fireEvent.change(screen.getByRole("textbox", { name: copy.universities.searchLabel }), { target: { value: BARE.name } });
    const keep = within(screen.getByRole("alert")).getByRole("button", { name: ui.keep });
    keep.focus();
    fireEvent.click(keep);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(document.body).not.toHaveFocus();
  });

  it("replaces a university in the same position", async () => {
    student("application_prep");
    await openList();
    add(NORTH, SMALL, TEI, SOUTH);
    fireEvent.click(within(screen.getByRole("alert")).getByRole("button", { name: named("replace", SMALL) }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expectAdded(NORTH, SOUTH, TEI);
    expect(document.body).not.toHaveFocus();
    fireEvent.click(link(3)!);
    await screen.findByRole("heading", { level: 1, name: ui.heading });
    await waitFor(() => expectSelected(NORTH, SOUTH, TEI));
  });
});
