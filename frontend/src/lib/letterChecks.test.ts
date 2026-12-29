/**
 * The fixed rules that look at a motivation letter ("Checks without AI" in docs/decisions/0033-motivation-letter.md).
 * The page: pages/Letter.preview.test.tsx. All texts are invented, and so are the universities, except where initials need real ones.
 */
import { describe, expect, it } from "vitest";
import { checkLetter, countWords, isUnchanged, sentencesOf } from "@/lib/letterChecks";

type Letter = Parameters<typeof checkLetter>[0];
const SECTIONS = ["opening", "field", "experiences", "program", "next"] as const;
type Section = (typeof SECTIONS)[number];
const OWN = "Example Academy";
const DETAILS: Letter["details"] = {
  language: "en", greeting: "", closing: "", name: "", email: "", phone: "", program: "", university: "", min: null, max: null, unit: "words",
};
/** Five words, which no rule finds. */
const PLAIN = "I repaired my neighbour's radio.";
/** A letter with the same plain text in every section, except for these. */
function letter(texts: Partial<Record<Section, string>> = {}, details: Partial<Letter["details"]> = {}): Letter {
  const section = (name: Section) => ({ answers: [], text: texts[name] ?? PLAIN, draft: null });
  return {
    opening: section("opening"), field: section("field"), experiences: section("experiences"), program: section("program"), next: section("next"),
    details: { ...DETAILS, ...details },
  };
}
const find = (own: Letter, others: string[] = [], university = OWN) => checkLetter(own, university, others);
const finding = (rule: string, part: string | null, quote = "", count: number | null = null) => ({ rule, part, quote, count });

describe("counting words", () => {
  it.each([
    ["", 0], [" \n ", 0], ["one", 1], ["  one   two\nthree\n\n", 3], ["I'm here.", 2], ["Știință și artă", 3],
  ])("%j", (text, count) => expect(countWords(text)).toBe(count));
});

describe("whether a draft was changed", () => {
  const DRAFT = "One part broke.\nI repaired it.";
  it.each([
    [DRAFT, true], ["  one PART broke. I  repaired it. \n", true], ["One part broke.\nI repaired it myself.", false], ["One part broke.", false], ["", false],
  ])("%j", (text, expected) => expect(isUnchanged(text, DRAFT)).toBe(expected));

  it("is never true without a draft", () => {
    expect(isUnchanged(DRAFT, null)).toBe(false);
    expect(isUnchanged("", null)).toBe(false);
  });
});

it("finds the sentences of a text", () => {
  /** The contract does not say whether the mark at the end belongs to it. */
  const sentences = (text: string) => sentencesOf(text).map((each) => each.trim().replace(/[.!?]+$/, ""));
  expect(sentences("I repaired it. It worked! Did it last?\nYes, for 2.5 years")).toEqual(["I repaired it", "It worked", "Did it last", "Yes, for 2.5 years"]);
  expect(sentences(" \n ")).toEqual([]);
});

describe("the checks of a letter", () => {
  it("find nothing in a plain one", () => expect(find(letter(), ["Synthetic University"])).toEqual([]));

  it("name the sections that are not written, in their order", () => {
    expect(find(letter({ next: "", field: " \n " }))).toEqual([finding("missing", "field"), finding("missing", "next")]);
  });

  it("count the words of the five sections, and not the details", () => {
    const own = (min: number | null, max: number | null) => find(letter({}, { min, max, greeting: "Dear reader, good morning,", closing: "Yours" }));
    expect(own(25, 25)).toEqual([]);
    expect(own(26, null)).toEqual([finding("short", null, "", 25)]);
    expect(own(null, 24)).toEqual([finding("long", null, "", 25)]);
    expect(own(26, 24), "while the student is still typing").toEqual([finding("short", null, "", 25), finding("long", null, "", 25)]);
  });

  it("count characters with their spaces", () => {
    const texts = Object.fromEntries(SECTIONS.map((name) => [name, name === "opening" ? "I ran. We sat." : ""]));
    const own = (max: number) => find(letter(texts, { max, unit: "characters" })).filter(({ rule }) => rule === "long");
    expect(own(14)).toEqual([]);
    expect(own(13)).toEqual([finding("long", null, "", 14)]);
  });

  it.each([
    ["First\n...\nThird", "..."], ["I met xxx there.", "xxx"], ["TODO the ending", "TODO"], ["I met [name of the teacher] there.", "[name of the teacher]"],
    ["Lorem ipsum dolor", "Lorem ipsum"],
  ])("find something still to fill in: %j", (text, quote) => expect(find(letter({ field: text }))).toEqual([finding("placeholder", "field", quote)]));

  it.each([["I waited... then it worked."], ["Todo lists help me."], ["I wrote it (at home)."]])("find nothing to fill in: %j", (text) =>
    expect(find(letter({ field: text }))).toEqual([]));

  describe("find the name of another university", () => {
    const ASE = "Academia de Studii Economice din București";

    it.each([
      ["I want to study at the Synthetic University.", "Synthetic University"], ["I want to study at the SYNTHETIC university.", "SYNTHETIC university"],
    ])("%j", (text, quote) => expect(find(letter({ program: text }), ["Synthetic University"])).toEqual([finding("university", "program", quote)]));

    it("whatever its marks", () => {
      expect(find(letter({ program: "Vreau la Universitatea Stiinta." }, { language: "ro" }), ["Universitatea Știința"]))
        .toEqual([finding("university", "program", "Universitatea Stiinta")]);
    });

    it("by its initials, only in capitals and as a word", () => {
      const own = (text: string) => find(letter({ program: text }), ["Academia de Studii Economice"]);
      expect(own("I want to study at ASE.")).toEqual([finding("university", "program", "ASE")]);
      for (const text of ["I want to study ase.", "I play in the BASE.", "I want to study at A."]) expect(own(text), text).toEqual([]);
    });

    it("by the initials that a student knows, without those of the city", () => {
      const own = letter({ program: "I want to study at ASE." });
      expect(find(own, ["Academia de Studii Economice din București"])).toEqual([finding("university", "program", "ASE")]);
    });

    it("also when it has the name of this one in it", () => {
      const own = letter({ program: "I want to study at the Polytechnic University of Bucharest." });
      expect(find(own, ["Polytechnic University of Bucharest"], "University of Bucharest"))
        .toEqual([finding("university", "program", "Polytechnic University of Bucharest")]);
    });

    it("not by only two initials", () => expect(find(letter({ program: "I met the SU there." }), ["Synthetic University"])).toEqual([]));

    it.each(["greeting", "closing", "university"] as const)("in the details too: %s", (field) => {
      expect(find(letter({}, { [field]: "Synthetic University" }), ["Synthetic University"])).toEqual([finding("university", "details", "Synthetic University")]);
    });

    it("not the one of this letter, nor a part of its name", () => {
      const own = letter({ program: `I want to study at ${ASE}, the ASE.` });
      expect(find(own, [ASE], ASE)).toEqual([]);
      expect(find(own, ["Academia de Studii Economice"], ASE)).toEqual([]);
    });

    it("once for a part, in the order of the parts", () => {
      const both = "Synthetic University or Invented College";
      expect(find(letter({ next: both, opening: both }), ["Synthetic University", "Invented College"]).map(({ rule, part }) => [rule, part]))
        .toEqual([["university", "opening"], ["university", "next"]]);
    });
  });

  describe("find a sentence that could be in anyone's letter", () => {
    it.each([
      ["From a young age I liked maps."], ["I have always been passionate about maps."], ["It is a prestigious university."], ["I want to broaden my horizons."],
      ["I WANT TO BROADEN MY HORIZONS."],
    ])("%j", (sentence) => {
      const found = find(letter({ opening: `${PLAIN} ${sentence} ${PLAIN}` }));
      expect(found).toEqual([finding("general", "opening", expect.any(String))]);
      expect(sentencesOf(sentence), "the whole sentence, and only that").toContain(found[0].quote);
    });

    it("the first one of a part", () => {
      const found = find(letter({ opening: "From a young age I liked maps. I want to broaden my horizons." }));
      expect(found).toEqual([finding("general", "opening", expect.stringContaining("young age"))]);
    });

    it("only in a letter in English", () => {
      expect(find(letter({ opening: "I want to broaden my horizons.", field: "" }, { language: "ro" }))).toEqual([finding("missing", "field")]);
    });
  });

  it("come in the order of the rules, then of the parts", () => {
    const own = letter({ opening: "I want to broaden my horizons.", field: "TODO", experiences: "I met xxx.", program: "The Synthetic University.", next: "" }, { min: 100, max: 5 });
    expect(find(own, ["Synthetic University"]).map(({ rule, part }) => [rule, part])).toEqual([
      ["missing", "next"], ["short", null], ["long", null], ["placeholder", "field"], ["placeholder", "experiences"], ["university", "program"], ["general", "opening"],
    ]);
  });
});
