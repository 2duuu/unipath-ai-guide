/**
 * Version 2's questions (docs/decisions/0018-quiz-v2-pages.md, "Questions"): every type of control,
 * limits, exclusive options, skipping, kept answers and exactly what is submitted.
 */
import { describe, expect, it } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { LANGUAGES } from "@/test/comparisonFixtures";
import { click, openQuiz, option, server } from "@/test/quizResults";
import {
  COURSE, EXTENDED, FULL_ANSWERS, INITIAL, KINDS, QUICK_ANSWERS, answersOf, cityBox, control, expectAnswer, findQuestion,
  findResults, forward, give, goBack, goOn, group, levelSelect, openV2, queryGroup, question, radio, replyWith, response,
  sameAnswers, setLevel, startFull, statusText, submitted, switchTo, textField, type Answers,
} from "@/test/quizV2";
import { v2Copy } from "@/test/quizV2Copy";

type Copy = Awaited<ReturnType<typeof openV2>>;
const INPUTS = { choice: "radio", grades: "radio", place: "radio", multiple_choice: "checkbox", fields: "checkbox" };
const SELECTED = Object.keys(QUICK_ANSWERS);

/** Opens a question of either quiz. Another one follows, so "Next" is not "Submit". */
async function openQuestion(id: string, language: "en" | "ro" = "en") {
  if (id in QUICK_ANSWERS || id === "career_goal" || id === "study_preference" || id === "activities" || id === "priorities") {
    return openV2([id, id === "degree" ? "budget" : "degree"], language);
  }
  replyWith("quick", response("quick"));
  const copy = await openV2(["degree"], language);
  goOn(copy);
  await findResults(copy, "quick");
  await startFull(copy, [id, id === "class_size" ? "support" : "class_size"], language);
  return copy;
}
const expectSkip = (copy: Copy) => {
  expect(forward(copy)).toHaveAccessibleName(v2Copy(copy).skip);
  expect(forward(copy)).toBeEnabled();
};
const expectNext = (copy: Copy) => {
  expect(forward(copy)).toHaveAccessibleName(copy.quiz.next);
  expect(forward(copy)).toBeEnabled();
};
/** Submits a quiz of the question on screen and the skipped one after it, and returns the sent answers. */
async function send(copy: Copy, kind: "quick" | "full" = "quick") {
  replyWith(kind, response(kind));
  goOn(copy);
  await waitFor(() => expect(screen.getByText(copy.quiz.progress(2, 2))).toBeInTheDocument());
  goOn(copy);
  await findResults(copy, kind);
  return submitted(kind).at(-1)!.answers;
}

describe.each(LANGUAGES)("controls in %s", (language) => {
  it.each(["degree", "career_goal", "grades", "subjects", "fields", "countries", "place", "class_size", "support", COURSE])(
    "shows %s as a group of native controls with the backend's texts",
    async (id) => {
      await openQuestion(id, language);
      const { type, options, labels, descriptions, question: text } = question(id, language);
      for (const option of options) {
        const input = control(id, option, language);
        expect(input.tagName).toBe("INPUT");
        expect(input.type).toBe(INPUTS[type]);
        expect(input).not.toBeChecked();
        expect(input).toBeEnabled();
        const extra = descriptions[option] === labels[option] ? "" : descriptions[option];
        expect(input).toHaveAccessibleDescription(extra);
        if (extra) expect(within(group(text)).getByText(extra)).toBeInTheDocument();
      }
      expect(within(group(text)).getAllByRole(INPUTS[type])).toHaveLength(options.length);
    },
  );

  it("shows the languages as native selects with \"I don't study in it\" and every level", async () => {
    const copy = await openQuestion("languages", language);
    const { options, levels, question: text } = question("languages", language);
    expect(within(group(text)).getAllByRole("combobox")).toHaveLength(options.length);
    for (const option of options) {
      const select = levelSelect(option, language);
      expect(select.tagName).toBe("SELECT");
      const shown = [...select.options].map((each) => each.textContent!.trim());
      expect(shown).toHaveLength(levels!.length + 1);
      expect(shown[0]).toBe(v2Copy(copy).noLevel);
      levels!.slice(0, 4).forEach((level, index) => expect(shown[index + 1]).toContain(level));
      if (language === "ro") expect(shown[5]).not.toMatch(/native/i);
      expect(select.selectedIndex).toBe(0);
    }
  });

  it("shows a text question as a labelled field with the longest length", async () => {
    await openQuestion("interest_text", language);
    expect(textField(language)).toHaveAttribute("maxlength", String(question("interest_text").max_length));
  });
});

describe("skipping", () => {
  it.each(["degree", "fields", "subjects", "grades", "countries", "languages", "class_size", "place", "interest_text", COURSE])(
    "offers to skip %s until it is answered",
    async (id) => {
      const copy = await openQuestion(id);
      expectSkip(copy);
      give(copy, id, { ...QUICK_ANSWERS, ...FULL_ANSWERS }[id]);
      expectNext(copy);
    },
  );

  it.each(["degree", "subjects"])("counts \"not sure\" as an answer to %s", async (id) => {
    const copy = await openQuestion(id);
    fireEvent.click(control(id, "not_sure"));
    expectNext(copy);
  });

  it("offers to skip again after the last choice is removed", async () => {
    const copy = await openQuestion("subjects");
    fireEvent.click(control("subjects", "physics"));
    fireEvent.click(control("subjects", "physics"));
    expectSkip(copy);
    expect(await send(copy)).toEqual({});
  });

  it("does not count spaces as an answer", async () => {
    const copy = await openQuestion("interest_text");
    give(copy, "interest_text", "   ");
    expectSkip(copy);
    expect(await send(copy, "full")).toEqual({});
  });

  it.each(KINDS)("submits the %s quiz without any answer", async (kind) => {
    const copy = await openQuestion(kind === "quick" ? "degree" : "class_size");
    await send(copy, kind);
    expect(submitted(kind)).toEqual([kind === "quick" ? { quiz_version: 2, answers: {} } : { answers: {} }]);
  });
});

it("says \"Submit\" on the last question, answered or not", async () => {
  const copy = await openV2(["degree"]);
  expect(forward(copy)).toHaveAccessibleName(copy.quiz.submit);
  fireEvent.click(control("degree", "master"));
  expect(forward(copy)).toHaveAccessibleName(copy.quiz.submit);
});

describe("clearing an answer", () => {
  const clearButton = (copy: Copy) => screen.queryByRole("button", { name: v2Copy(copy).clearAnswer });

  it.each<[string, string, Answers[string]]>([
    ["a choice", "degree", "master"],
    ["\"not sure\"", "degree", "not_sure"],
    ["a course rating", COURSE, "none"],
    ["a diploma without a range", "grades", { diploma: "ib" }],
    ["a diploma with a range", "grades", { diploma: "ro_bac", range: "9_9.49" }],
    ["a kind of place", "place", { kind: "small_town" }],
    ["\"specific cities\" without a city", "place", { kind: "cities" }],
    ["specific cities", "place", { kind: "cities", cities: ["Bucharest"] }],
  ])("removes %s", async (_, id, answer) => {
    const copy = await openQuestion(id);
    expect(clearButton(copy)).toBeNull();
    give(copy, id, answer);
    click(v2Copy(copy).clearAnswer);

    expectAnswer(copy, id, undefined);
    expect(queryGroup(v2Copy(copy).gradeRange)).toBeNull();
    expect(queryGroup(v2Copy(copy).cities)).toBeNull();
    expect(clearButton(copy)).toBeNull();
    expectSkip(copy);
    expect(control(id, question(id).options[0])).toHaveFocus();
    expect(await send(copy, id in QUICK_ANSWERS ? "quick" : "full")).toEqual({});
  });

  it.each(["subjects", "fields", "languages", "interest_text"])("has no button for %s, which can be cleared directly", async (id) => {
    const copy = await openQuestion(id);
    expect(v2Copy(copy).clearAnswer).toBeTruthy();
    give(copy, id, { ...QUICK_ANSWERS, ...FULL_ANSWERS }[id]);
    expect(clearButton(copy)).toBeNull();
  });
});

describe("several choices", () => {
  it.each(["subjects", "fields"])("stops at the limit of %s and says so", async (id) => {
    const copy = await openQuestion(id);
    const { options, max_selections: max, exclusive = [] } = question(id);
    const message = v2Copy(copy).limit(max!);
    const normal = options.filter((option) => !exclusive.includes(option));
    const chosen = normal.slice(1, max! + 1);

    chosen.slice(0, -1).forEach((option) => fireEvent.click(control(id, option)));
    expect(statusText()).not.toContain(message);
    for (const option of options) expect(control(id, option)).toBeEnabled();

    fireEvent.click(control(id, chosen.at(-1)!));
    expect(statusText()).toContain(message);
    for (const option of options) {
      const free = chosen.includes(option) || exclusive.includes(option);
      expect(control(id, option).disabled, option).toBe(!free);
    }

    fireEvent.click(control(id, chosen[0]));
    expect(statusText()).not.toContain(message);
    for (const option of options) expect(control(id, option)).toBeEnabled();
  });

  it("has no limit without a maximum", async () => {
    await openQuestion("support");
    const options = ["state_funded", "scholarship", "dorm"];
    options.forEach((option) => fireEvent.click(control("support", option)));
    for (const option of question("support").options) expect(control("support", option)).toBeEnabled();
    for (const option of options) expect(control("support", option)).toBeChecked();
  });

  it.each([
    ["countries", "anywhere", ["DE", "RO"]],
    ["countries", "not_sure", ["DE"]],
    ["countries", "not_sure", ["anywhere"]],
    ["subjects", "not_sure", ["mathematics", "physics", "chemistry"]],
    ["support", "none", ["dorm"]],
  ])("in %s, %s and other options replace each other", async (id, alone, others) => {
    const copy = await openQuestion(id);
    others.forEach((option) => fireEvent.click(control(id, option)));
    expectAnswer(copy, id, others);
    fireEvent.click(control(id, alone));
    expectAnswer(copy, id, [alone]);
    fireEvent.click(control(id, others[0]));
    expectAnswer(copy, id, [others[0]]);
    expect(await send(copy, id === "support" ? "full" : "quick")).toEqual({ [id]: [others[0]] });
  });

  it.each(LANGUAGES)("shows \"Anywhere in Europe\" first in %s", async (language) => {
    await openQuestion("countries", language);
    const { question: text, labels } = question("countries", language);
    expect(within(group(text)).getAllByRole("checkbox")[0]).toHaveAccessibleName(labels.anywhere);
  });
});

describe("the main field", () => {
  const LABELS = question("fields").labels;
  const main = (copy: Copy, option: string) => radio(v2Copy(copy).mainField, LABELS[option]);
  const pick = (...options: string[]) => options.forEach((option) => fireEvent.click(control("fields", option)));

  it("is the only chosen field, without asking", async () => {
    const copy = await openQuestion("fields");
    pick("law");
    expect(queryGroup(v2Copy(copy).mainField)).toBeNull();
    expect(await send(copy)).toEqual({ fields: { options: ["law"], main: "law" } });
  });

  it("is asked among the chosen fields only, and is the first chosen one until the student picks", async () => {
    const copy = await openQuestion("fields");
    pick("law", "computing_it"); // the page lists them in the other order
    const asked = within(group(v2Copy(copy).mainField)).getAllByRole("radio");
    expect(asked).toHaveLength(2);
    expect(main(copy, "law")).toBeChecked();
    expect(main(copy, "computing_it")).not.toBeChecked();
    expect(await send(copy)).toEqual({ fields: sameAnswers({ options: ["law", "computing_it"], main: "law" }) });
  });

  it("stays the picked one when another field is added or removed", async () => {
    const copy = await openQuestion("fields");
    pick("law", "computing_it");
    fireEvent.click(main(copy, "computing_it"));
    pick("engineering", "law");
    expect(main(copy, "computing_it")).toBeChecked();
    expect(await send(copy)).toEqual({ fields: sameAnswers({ options: ["computing_it", "engineering"], main: "computing_it" }) });
  });

  it("is the first chosen one again after the main one is removed", async () => {
    const copy = await openQuestion("fields");
    pick("law", "engineering", "computing_it");
    fireEvent.click(main(copy, "engineering"));
    pick("engineering");
    expect(main(copy, "law")).toBeChecked();
    pick("law");
    expect(queryGroup(v2Copy(copy).mainField)).toBeNull();
    expect(await send(copy)).toEqual({ fields: { options: ["computing_it"], main: "computing_it" } });
  });
});

describe("grades", () => {
  const { labels, ranges, range_labels } = question("grades");
  const diploma = (id: string) => fireEvent.click(control("grades", id));

  it("needs a range for a diploma that has them", async () => {
    const copy = await openQuestion("grades");
    const texts = v2Copy(copy);
    expect(queryGroup(texts.gradeRange)).toBeNull();
    diploma("ro_bac");
    expect(forward(copy)).toBeDisabled();
    expect(screen.getByText(texts.gradeRangeMissing)).toBeInTheDocument();
    const shown = within(group(texts.gradeRange)).getAllByRole("radio");
    expect(shown).toHaveLength(ranges!.ro_bac.length);
    ranges!.ro_bac.forEach((range, index) => expect(shown[index]).toHaveAccessibleName(range_labels!.ro_bac[range]));

    fireEvent.click(shown[2]);
    expect(screen.queryByText(texts.gradeRangeMissing)).not.toBeInTheDocument();
    expectNext(copy);
    expect(await send(copy)).toEqual({ grades: { diploma: "ro_bac", range: ranges!.ro_bac[2] } });
  });

  it("clears the range when the diploma changes, also when it changes back", async () => {
    const copy = await openQuestion("grades");
    give(copy, "grades", { diploma: "ro_bac", range: "9_9.49" });
    for (const id of ["ib", "ro_bac"]) {
      diploma(id);
      for (const input of within(group(v2Copy(copy).gradeRange)).getAllByRole("radio")) expect(input).not.toBeChecked();
      expect(forward(copy)).toBeDisabled();
    }
  });

  it("asks for no range for another diploma, and sends none", async () => {
    const copy = await openQuestion("grades");
    give(copy, "grades", { diploma: "ro_bac", range: "9_9.49" });
    diploma("other");
    expect(control("grades", "other")).toHaveAccessibleName(labels.other);
    expect(queryGroup(v2Copy(copy).gradeRange)).toBeNull();
    expectNext(copy);
    expect(await send(copy)).toEqual({ grades: { diploma: "other" } });
  });
});

describe("languages", () => {
  it("sends the languages with a level, and none that was removed", async () => {
    const copy = await openQuestion("languages");
    setLevel("de", "C1");
    setLevel("en", "B1");
    setLevel("ro", "native");
    setLevel("en", "B2");
    setLevel("de", null);
    expect(await send(copy)).toEqual({ languages: sameAnswers(QUICK_ANSWERS.languages) });
  });

  it("offers to skip again after the last language is removed", async () => {
    const copy = await openQuestion("languages");
    setLevel("de", "C1");
    expectNext(copy);
    setLevel("de", null);
    expectSkip(copy);
    expect(await send(copy)).toEqual({});
  });

  it("stops at the limit and says so", async () => {
    const copy = await openQuestion("languages");
    const { options, max_selections: max } = question("languages");
    const message = v2Copy(copy).limit(max!);
    const chosen = options.slice(1, max! + 1);
    chosen.slice(1).forEach((option) => setLevel(option, "B2"));
    expect(statusText()).not.toContain(message);
    setLevel(chosen[0], "B2");
    expect(statusText()).toContain(message);
    for (const option of options) expect(levelSelect(option).disabled, option).toBe(!chosen.includes(option));

    setLevel(chosen[0], null);
    expect(statusText()).not.toContain(message);
    for (const option of options) expect(levelSelect(option)).toBeEnabled();
  });
});

describe("the place", () => {
  it("asks for cities only with \"specific cities\", and is not answered without one", async () => {
    const copy = await openQuestion("place");
    const name = v2Copy(copy).cities;
    expect(queryGroup(name)).toBeNull();
    fireEvent.click(control("place", "cities"));
    const { cities } = question("place");
    expect(within(group(name)).getAllByRole("checkbox")).toHaveLength(cities!.length);
    expectSkip(copy);
    fireEvent.click(cityBox(copy, cities![0]));
    expectNext(copy);
    fireEvent.click(cityBox(copy, cities![0]));
    expectSkip(copy);
    expect(await send(copy, "full")).toEqual({});
  });

  it("sends the chosen cities", async () => {
    const copy = await openQuestion("place");
    const cities = question("place").cities!.slice(1);
    give(copy, "place", { kind: "cities", cities });
    expect(await send(copy, "full")).toEqual({ place: { kind: "cities", cities: sameAnswers(cities) } });
  });

  it("sends no cities with another kind of place", async () => {
    const copy = await openQuestion("place");
    give(copy, "place", FULL_ANSWERS.place);
    fireEvent.click(control("place", "big_city"));
    expect(queryGroup(v2Copy(copy).cities)).toBeNull();
    expectNext(copy);
    expect(await send(copy, "full")).toEqual({ place: { kind: "big_city" } });
  });
});

describe("answers", () => {
  /** Every question of both quizzes, answered; `atEnd` runs on the last question. */
  async function answerAll(kind: "quick" | "full", atEnd: (copy: Copy, answers: Answers, ids: string[]) => Promise<Copy>) {
    const answers = answersOf(kind);
    const ids = Object.keys(answers);
    replyWith("quick", response("quick"));
    replyWith("full", response("full"));
    let copy = await openV2(kind === "quick" ? ids : ["degree"]);
    if (kind === "full") {
      goOn(copy);
      await findResults(copy, "quick");
      await startFull(copy, ids);
    }
    for (const id of ids) {
      await findQuestion(id);
      give(copy, id, answers[id]);
      if (id !== ids.at(-1)) goOn(copy);
    }
    copy = await atEnd(copy, answers, ids);
    goOn(copy);
    await findResults(copy, kind);
    const rest = kind === "quick" ? { quiz_version: 2 } : {};
    expect(submitted(kind)).toEqual([{ ...rest, answers: sameAnswers(answers) }]);
  }

  it.each(KINDS)("of the %s quiz are kept back and forth, and sent as chosen", (kind) =>
    answerAll(kind, async (copy, answers, ids) => {
      expect(forward(copy)).toHaveAccessibleName(copy.quiz.submit);
      for (const id of [...ids].reverse()) {
        await findQuestion(id);
        expectAnswer(copy, id, answers[id]);
        if (id !== ids[0]) goBack(copy);
      }
      for (const id of ids) {
        await findQuestion(id);
        expectAnswer(copy, id, answers[id]);
        if (id !== ids.at(-1)) goOn(copy);
      }
      return copy;
    }));

  it.each(KINDS)("of the %s quiz are kept when the language changes", (kind) =>
    answerAll(kind, async (_copy, answers, ids) => {
      const copy = await switchTo("ro");
      expect(await findQuestion(ids.at(-1)!, "ro")).toBeInTheDocument(); // the same position
      for (const id of [...ids].reverse()) {
        await findQuestion(id, "ro");
        expectAnswer(copy, id, answers[id], "ro");
        if (id !== ids[0]) goBack(copy);
      }
      for (const id of ids.slice(0, -1)) {
        await findQuestion(id, "ro");
        goOn(copy);
      }
      await findQuestion(ids.at(-1)!, "ro");
      const url = kind === "quick" ? INITIAL : EXTENDED;
      expect(server.requests(url).map((each) => each.headers.get("Accept-Language"))).toEqual(["en", "ro"]);
      return copy;
    }));

  it("leave out the skipped questions", async () => {
    replyWith("quick", response("quick"));
    const copy = await openV2(SELECTED);
    for (const id of SELECTED) {
      await findQuestion(id);
      if (id === "budget" || id === "languages") give(copy, id, QUICK_ANSWERS[id]);
      goOn(copy);
    }
    await findResults(copy, "quick");
    const { budget, languages } = QUICK_ANSWERS;
    expect(submitted("quick")).toEqual([{ quiz_version: 2, answers: sameAnswers({ budget, languages }) }]);
  });
});

it("moves focus to the new heading when the full quiz starts", async () => {
  const copy = await openQuestion("class_size");
  expect(screen.getByRole("heading", { level: 1, name: copy.quiz.title.extended })).toHaveFocus();
});

// A regression guard: version 1's own tests cover the rest of its page.
it("keeps version 1's buttons for version 1's questions", async () => {
  await openQuiz();
  expect(option()).toBeInTheDocument();
  expect(screen.queryAllByRole("radio")).toEqual([]);
});
