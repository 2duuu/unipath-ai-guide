/**
 * The fixed rules behind the phrasing help: language, topic and ideas for an entry of the CV (docs/decisions/0030-phrasing-help-in-the-cv.md).
 * The rule `wish`: docs/decisions/0031-rephrasing-with-ai-in-the-cv.md.
 * The texts of the help: cvPhrasing.texts.test.ts. The page: pages/Training.phrasing.test.tsx. All texts are invented.
 */
import { describe, expect, it } from "vitest";
import { RULES, TOPICS, ideasOf, languageOf, topicOf } from "@/lib/cvPhrasing";

type Values = Record<string, string>;
type Section = Parameters<typeof ideasOf>[0];
const EXPERIENCE = { title: "", place: "", start: "", end: "", details: "" };
const EMPTY: Record<Section, Values> = {
  education: EXPERIENCE, projects: EXPERIENCE, activities: EXPERIENCE, awards: { title: "", place: "", start: "", details: "" },
  languages: { language: "", level: "" }, skills: { name: "", details: "" },
};
const SECTIONS = Object.keys(EMPTY) as Section[];
const WITH_DETAILS: Section[] = ["education", "projects", "activities", "awards", "skills"];
const DONE: Section[] = ["projects", "activities"];
const entry = (section: Section, values: Values): Values => ({ ...EMPTY[section], ...values });
const ideas = (details: string, section: Section = "activities") => ideasOf(section, entry(section, { details }));
const rules = (details: string, section: Section = "activities") => ideas(details, section).map(({ rule }) => rule);
const ideaOf = (rule: string, details: string, section: Section = "activities") => ideas(details, section).find((each) => each.rule === rule);

const withoutMarks = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "");
const withCedillas = (text: string) => text.replace(/[șțȘȚ]/g, (letter) => ({ ș: "ş", ț: "ţ", Ș: "Ş", Ț: "Ţ" })[letter]!);
/** As written, without Romanian marks, with the old letters, and in capitals. */
const variants = (text: string) => [...new Set([text, withoutMarks(text), withCedillas(text), text.toLocaleUpperCase("ro")])];

it("has the topics and rules in the order of the contract", () => {
  expect([...TOPICS]).toEqual(["care", "tutoring", "volunteering", "council", "sport", "music", "stage", "coding", "science", "creative", "event", "job"]);
  expect([...RULES]).toEqual(["duty", "part", "vague", "claim", "wish", "empty", "passive", "broad", "team", "long", "number"]);
});

describe("the language of an entry", () => {
  /** Whatever the titles in the PDF are. */
  const always = (section: Section, values: Values) => [languageOf(section, entry(section, values), "en"), languageOf(section, entry(section, values), "ro")];

  it.each([
    ["Worked with a team of eight"], ["I sang at the concerts"], ["THE CLUB"], ["We met on Mondays, in school"], ["My project was for my class"], ["to"],
  ])("is English for %j", (details) => expect(always("activities", { details })).toEqual(["en", "en"]));
  it.each([
    ["Am lucrat cu o echipă de opt elevi"], ["Am lucrat cu o echipa de opt elevi"], ["AM ORGANIZAT UN CONCERT"], ["Proiectul meu pentru scoala"], ["pe care"], ["clubul"],
    ["Învățător"], ["ŢARA"], ["şah"], ["Țesături"], ["Gândire"], ["Pâine"],
  ])("is Romanian for %j", (details) => expect(always("activities", { details })).toEqual(["ro", "ro"]));
  it.each([
    [""], ["Robot"], ["Python, HTML"], ["club la"], ["theory, format, onion"], ["lake, dentist, unit"], ["2024 - 2026"],
  ])("is that of the titles for %j", (details) => expect(always("activities", { details })).toEqual(["en", "ro"]));

  it("counts every word of the title, the organisation and the details, and nothing else", () => {
    expect(always("projects", { title: "The robot" })).toEqual(["en", "en"]);
    expect(always("projects", { place: "Clubul Exemplu" })).toEqual(["ro", "ro"]);
    expect(always("projects", { title: "The robot", place: "cu Ana", details: "cu Dan" })).toEqual(["ro", "ro"]);
    expect(always("projects", { title: "Robot", start: "din mai", end: "the end of the year" })).toEqual(["en", "ro"]);
    expect(always("awards", { place: "Example school" })).toEqual(["en", "en"]);
    expect(always("education", { title: "Matematică" })).toEqual(["ro", "ro"]);
    expect(always("skills", { name: "Lucrul cu lemnul" })).toEqual(["ro", "ro"]);
    expect(always("skills", { name: "Python", details: "For the station" })).toEqual(["en", "en"]);
  });
});

describe("the topic of an entry", () => {
  const topic = (title: string) => topicOf("activities", entry("activities", { title }));
  const WORDS: Record<string, string[]> = {
    care: [
      "My brothers", "Sister", "Siblings", "Grandmother", "Grandfather's garden", "Grandparents", "Babysitting", "Fratele meu", "Frate", "Frații mei", "Sora mea", "Surorile mele", "Bunica",
      "Bunicul", "Nepoții",
    ],
    tutoring: ["Tutoring", "Homework", "Teaching", "Teach maths", "I taught maths", "Mentoring", "Meditații", "Meditez", "Teme", "Temele celor mici", "Mentorat", "Am predat", "Învăț pe alții"],
    volunteering: ["Volunteering", "Volunteer", "Charity", "Animal shelter", "Donations", "Voluntariat", "Concert caritabil", "Adăpost de animale", "Donații"],
    council: ["Student council", "Class representative", "Club president", "Consiliul elevilor", "Șef de clasă", "Șefa clasei", "Șeful clasei", "Președintele clubului", "Președintă"],
    sport: [
      "Football", "Basketball", "Volleyball", "Handball", "Swimming", "Tennis", "Athletics", "Judo", "Karate", "Chess", "Sports club", "Fotbal", "Baschet", "Volei", "Handbal", "Înot",
      "Înotător", "Tenis", "Atletism", "Șah", "Sportul meu", "Physical education", "Running club", "Running team", "Cross-country", "Rugby", "Hockey", "Gymnastics", "Fencing", "Cycling", "Paintball", "Educație fizică", "Alergare",
      "Hochei", "Gimnastică", "Scrimă", "Ciclism",
    ],
    music: [
      "Choir", "School band", "Piano", "Guitar", "Violin", "Music", "Musical evening", "Orchestra", "I sing", "Singing", "Singer", "Cor", "Corul liceului", "Trupa rock", "Pian", "Chitară",
      "Vioară", "Muzică", "Muzicuță",
    ],
    stage: ["Theatre", "Theater", "Debates", "Drama", "Dancer", "Dancing", "Teatru", "Dezbateri", "Debate", "Dansuri", "Actorie", "Trupa de teatru", "Trupa de dansuri populare"],
    coding: [
      "Robotics", "Programming", "Programmer", "Coding", "Website", "An app", "Software", "Computer game", "Video games", "Programmed a lamp", "Robotică", "Programare", "Am programat", "Programez", "Un site", "Site-ul liceului",
      "Aplicație", "Aplicații", "Un joc video", "Joc pe calculator", "Jocuri video", "Jocuri pe calculator",
    ],
    science: [
      "Experiments", "Research", "Laboratory", "Sensors", "Weather station", "Biology", "Chemistry", "Physics", "Astronomy", "Experimente", "Cercetare", "Laboratorul", "Senzori", "Stație meteo",
      "Biologie", "Chimie", "Fizică", "Astronomie",
    ],
    creative: [
      "Photography", "Drawing", "Painter", "Writing", "Blog", "School magazine", "Videos", "Films", "Fotografie", "Desene", "Pictură", "Scriere", "Paint", "Painted walls", "Paintings", "Scris de mână", "Scrisul", "Scriu versuri", "Scriitor", "Revista liceului", "Video", "Filmare",
    ],
    event: ["Event", "Events", "Festival", "Book fair", "Class trip", "Fundraising", "Evenimente", "Festivalul", "Târg", "Târgul", "Târguri", "Excursie", "Strângere de fonduri"],
    job: [
      "Holiday job", "Shop", "Restaurant", "Waiter", "Waitress", "Summer work", "Internship", "Loc de muncă", "Magazin", "Magazinul", "Restaurantul", "Ospătar", "Ospătăriță", "Munca de vară",
    ],
  };
  it.each(Object.entries(WORDS))("is %s, in both languages", (expected, titles) => {
    for (const title of titles) for (const typed of variants(title)) expect(topic(typed), typed).toBe(expected);
  });

  it.each([
    "", "Synthetic", "Transport", "Husband", "Bandage", "Apple", "Fairly", "Shopping", "Jobless", "Corect", "Cord", "Microbiology", "Eventually", "Single", "Lucrat singur", "Target", "Târgu Mureș",
    "Program de lucru", "Programul", "Meditation", "Weather", "Work", "Șef de echipă", "Triple", "Gamer", "Sahara", "Un joc", "Jocuri de societate", "Running", "Running the book table", "Board game evenings", "Trupa liceului", "Exchange programme", "Erasmus+ programme", "Descriere",
  ])("is none for %j", (title) => expect(topic(title)).toBeNull());

  it("comes from the word that stands first", () => {
    expect(topic("Volunteering in a football club")).toBe("volunteering");
    expect(topic("Football for volunteers")).toBe("sport");
    expect(topic("Sora mea și fotbal")).toBe("care");
    expect(topic("Fotbal cu sora mea")).toBe("sport");
    expect(topic("Weather station with an app")).toBe("science");
    // "Running" is no sport here.
    expect(topic("Running the school shop")).toBe("job");
    expect(topic("Running a charity")).toBe("volunteering");
  });
  it("is the higher row when two fit at the same place", () => {
    expect(topic("Magazine")).toBe("creative"); // the Romanian "magazin*" is a job
    expect(topic("Magazin")).toBe("job");
  });
  it("comes from the title, else from the organisation, else from the details", () => {
    const all = { title: "Goalkeeper", place: "Example choir", details: "Football" };
    expect(topicOf("activities", entry("activities", { ...all, title: "Chess" }))).toBe("sport");
    expect(topicOf("activities", entry("activities", all))).toBe("music");
    expect(topicOf("activities", entry("activities", { ...all, place: "Example" }))).toBe("sport");
    expect(topicOf("activities", entry("activities", { start: "Football", end: "Choir" }))).toBeNull();
  });
  it("is only there in projects and activities", () => {
    for (const section of SECTIONS) {
      const values = Object.fromEntries(Object.keys(EMPTY[section]).map((name) => [name, "Football"]));
      expect(topicOf(section, values), section).toBe(DONE.includes(section) ? "sport" : null);
    }
  });
});

const RESPONSIBLE = ["responsabil", "responsabilă"].flatMap((word) => ["de", "cu", "pentru"].map((next) => `${word} ${next}`));
const DONE_WORDS = ["organizat", "făcut", "realizat", "construit", "creat", "scris", "ținut"];
const pluralOf = (word: string) => (word === "scris" ? "scriși" : word.replace(/t$/, "ți"));
/** Every phrase of the contract's table that is found as it stands. */
const PHRASES: Record<string, string[]> = {
  duty: [
    "responsible for", "in charge of", "my role was", "my job was", "my task was", ...RESPONSIBLE, "rolul meu", "sarcina mea", "m-am ocupat de", "m-am ocupat cu",
  ],
  part: [
    "helped with", "helped out", "took part in", "participated in", "involved in", "was part of", "am ajutat la", "am ajutat cu", "am participat la", "implicat în", "implicată în",
    "am făcut parte din", "am luat parte la",
  ],
  vague: ["things", "stuff", "various", "a lot of", "lots of", "etc", "lucruri", "chestii", "diverse", "tot felul de", "o mulțime de"],
  claim: [
    "hardworking", "hard-working", "team player", "passionate", "communication skills", "leadership skills", "people skills", "fast learner", "quick learner", "muncitor",
    "muncitoare", "pasionat", "pasionată", "motivat", "motivată", "ambițios", "ambițioasă", "abilități de comunicare", "spirit de echipă", "învăț repede",
  ],
  wish: [
    "i enjoy", "i like", "i love", "i'm interested in", "i\u2019m interested in", "i am interested in", "îmi place", "îmi plac", "ador", "mă interesează", "sunt interesat de",
    "sunt interesată de",
  ],
  empty: ["very", "really", "successfully", "foarte", "cu succes"],
  passive: [
    ...["was", "were"].flatMap((be) => ["organised", "organized", "made", "built", "created", "done", "written", "held", "planned"].map((word) => `${be} ${word}`)),
    ...["s-a", "s-au", "a fost", "au fost"].flatMap((be) => DONE_WORDS.flatMap((word) => [word, `${word}ă`, `${word}e`, pluralOf(word)]).filter((word) => word !== "ținută").map((word) => `${be} ${word}`)),
  ],
};
const APPLIES: Record<string, Section[]> = {
  duty: DONE, part: DONE, vague: WITH_DETAILS, claim: WITH_DETAILS, wish: WITH_DETAILS, empty: WITH_DETAILS, passive: DONE, team: DONE, long: WITH_DETAILS, number: DONE,
};
const words = (count: number) => Array.from({ length: count }, (_, index) => `word${index + 1}`).join(" ");

describe("the ideas for a text", () => {
  it.each(Object.entries(PHRASES))("have the rule %s, with each of its words where they stand and as they were typed", (rule, phrases) => {
    for (const phrase of phrases) {
      for (const typed of variants(phrase)) {
        for (const [before, after] of [["", " here 2025"], ["In 2025 Ana (", ") here"], ["2025: Țară, ", ""]]) {
          const text = `${before}${typed}${after}`;
          expect(ideaOf(rule, text), text).toEqual({ rule, field: "details", start: before.length, end: before.length + typed.length, quote: typed });
        }
      }
    }
  });

  it("come only in the sections of their rule", () => {
    const texts: Record<string, string> = {
      ...Object.fromEntries(Object.entries(PHRASES).map(([rule, [first]]) => [rule, `${first} it 2025`])),
      team: "We met in 2025", long: `${words(26)}.`, number: "Built a robot with some friends there",
    };
    for (const [rule, text] of Object.entries(texts)) {
      expect(WITH_DETAILS.filter((section) => ideaOf(rule, text, section)), rule).toEqual(APPLIES[rule]);
    }
    for (const text of Object.values(texts)) expect(ideasOf("languages", { language: text, level: "" })).toEqual([]);
  });

  it.each([
    // Parts of other words
    "Something 2", "Everything 2", "Stuffed toys 2", "Every week, 2 hours", "Etcetera 2", "Unmotivated 2", "Variously 2", "Diversele 2", "Lucrurile 2", "Motivation 2", "Pasionate 2",
    // Only a part of the phrase
    "Responsible 2", "In charge 2", "My role 2", "Helped 2 classmates", "Took part 2", "Involved 2", "Am ajutat 2 colegi", "Am participat 2 ani", "Responsabil 2", "Implicat 2", "Rolul 2", "A lot 2",
    "Team of 2 players", "Communication 2", "Spirit 2", "Repede 2", "Succes 2",
    // Not what somebody did
    "It was fun 2", "They were late 2", "S-a dus 2", "S-au adunat 2", "A fost frumos 2", "Au fost 2", "Am organizat 2 concerte", "Am construit 2 roboți", "Organised 2 concerts", "Wrote 2 pages",
    // Something the student did, not a claim
    "Motivated the 2 teams", "Motivated my 2 friends", "Motivated our 2 teams with my plan", "Motivated other pupils 2", "Am motivat 2 colegi",
    "Motivated 20 classmates to recycle paper.", "Motivated younger players at 2 matches a week", "Motivated students to vote, and 90 did", "Coached and motivated 10 players", "I-am motivat pe cei 2 frați",
    // Something the student did, or a part of the phrase
    "I enjoyed 2 days", "I liked 2 of them", "I loved it 2", "Enjoy 2", "Like 2 others", "Likely 2", "Interested in 2", "They like 2", "Îmi plăcea 2", "Place 2", "Adorabil 2", "Matador 2", "Interesează 2",
    "Sunt interesat 2", "Mă interesau 2",
    // Who did it is there
    "All 9 cakes were made by me", "The set was built in 3 days by my uncle and me", "A fost scris de mine, 10 pagini", "Au fost create 3 afișe de mine", "S-a construit în 2 zile de către clasă",
    "Afișele au fost făcute de noi, 2 zile",
    // Words that only begin like one of the list
    "Site-ul a fost creativ, 200 de vizite", "A fost scrisoarea lui către primar, 2 pagini", "Festivalul a fost creatorul unei tradiții de 5 ani", "A fost ținuta de scenă, 4 costume", "A fost ținută, 4 costume",
    // A company, and "us"
    "Am lucrat la Exemplu S.A. 2 luni", "The 2 teachers showed us", "The mayor gave us an award in 2024", "A contest of the US embassy, 2025",
    // "noi" that means "new", and words with "us" and "we" in them
    "Reguli noi 2", "Am învățat 2 cântece noi", "Course, bus, 2 houses, west",
    "", " \n ",
  ])("are none for %j", (details) => {
    for (const section of WITH_DETAILS) expect(ideas(details, section), section).toEqual([]);
  });

  it("know a claim from something that the student did, also later in the text", () => {
    const text = "Motivated the 2 teams. I am motivated.";
    expect(ideas(text)).toEqual([{ rule: "claim", field: "details", start: text.lastIndexOf("motivated"), end: text.length - 1, quote: "motivated" }]);
    expect(rules("Sunt motivat 2")).toEqual(["claim"]);
    expect(rules("Am motivat 2 colegi. Sunt motivat.")).toEqual(["claim"]);
  });

  it("take \"motivated\" for a claim only after some words", () => {
    for (const before of ["I am", "I'm", "I’m", "She is", "A", "Very", "Highly", "I AM"]) {
      const text = `${before} motivated 2`;
      expect(ideaOf("claim", text), text).toEqual({ rule: "claim", field: "details", start: before.length + 1, end: before.length + 10, quote: "motivated" });
    }
  });

  it("find a wish beside other rules, after a claim at the same place in the order", () => {
    expect(ideas("I enjoy programming")).toEqual([{ rule: "wish", field: "details", start: 0, end: 7, quote: "I enjoy" }]);
    expect(rules("I like very hard puzzles, 2 a week")).toEqual(["wish", "empty"]);
    expect(rules("I am passionate and I love 2 sports")).toEqual(["claim", "wish"]);
    expect(rules("Îmi place foarte mult șahul, 2 ani")).toEqual(["wish", "empty"]);
    expect(ideas("I love 2 sports and I like 3 games").map(({ quote }) => quote), "once").toEqual(["I love"]);
  });

  it("know \"ș.a.\" from a company", () => {
    for (const typed of ["ș.a.", "ş.a.", "s.a."]) {
      expect(ideas(`Mere, pere ${typed} 2`), typed).toEqual([{ rule: "vague", field: "details", start: 11, end: 15, quote: typed }]);
    }
  });

  it("look for who did it only later in the same sentence", () => {
    const quotes = (text: string) => ideas(text).map(({ rule, quote }) => `${rule}: ${quote}`);
    expect(quotes("It was built in 2 days. Come by bus")).toEqual(["passive: was built"]);
    expect(quotes("By May it was built, 2 m high")).toEqual(["passive: was built"]);
    expect(quotes("S-a organizat în 2 zile. Afișul e de mine")).toEqual(["passive: S-a organizat"]);
    expect(quotes("The 9 cakes were made by me. The hall was built in 2 days.")).toEqual(["passive: was built"]);
  });

  it("give the first words that a rule finds, and each rule once", () => {
    expect(ideas("I had 2 lots of stuff and various things").map(({ rule, quote }) => [rule, quote])).toEqual([["vague", "lots of"]]);
    expect(ideas("Am strâns 2 chestii, diverse lucruri etc.").map(({ rule, quote }) => [rule, quote])).toEqual([["vague", "chestii"]]);
  });

  it("have places in the text as typed, whatever stands before", () => {
    for (const before of ["İstanbul 2 ", "Cafe\u0301 2 ", "🎻🎻 2 ", "Straße ŞŢ 2 ", "  \n\n 2 ", "“I’m” 2 "]) {
      const [idea, ...others] = ideas(`${before}Foarte bine`);
      expect(others).toEqual([]);
      expect(idea, before).toMatchObject({ rule: "empty", start: before.length, end: before.length + 6, quote: "Foarte" });
    }
  });

  it("look at the details, not at the title or the other fields", () => {
    const text = "Very various things";
    for (const section of WITH_DETAILS) {
      expect(ideasOf(section, Object.fromEntries(Object.keys(EMPTY[section]).map((name) => [name, name === "details" ? "" : text]))), section).toEqual([]);
    }
  });

  describe("about a broad name", () => {
    const broad = (name: string, details = "") => ideasOf("skills", { name, details });
    it.each(["computer", "computers", "IT", "communication", "office", "microsoft office", "social media", "sport", "calculator", "calculatoare", "comunicare", "rețele sociale"])("are there when it is only %j", (name) => {
      for (const typed of variants(name)) expect(broad(typed), typed).toEqual([{ rule: "broad", field: "name", start: 0, end: typed.length, quote: typed }]);
    });
    it.each(["Computer graphics", "IT support", "Communication in English", "Editing in Microsoft Office", "Sports", "Calculator grafic", "Comunicare în engleză", "Python", ""])("are not there for %j", (name) =>
      expect(broad(name)).toEqual([]));
    it("do not look at the details, or at the names of other sections", () => {
      expect(broad("Python", "Computer")).toEqual([]);
      for (const section of ["education", "projects", "activities", "awards"] as const) expect(ideasOf(section, entry(section, { title: "Sport" })), section).toEqual([]);
      expect(ideasOf("languages", { language: "Communication", level: "" })).toEqual([]);
    });
    it("come before those for the details", () => {
      expect(broad("Computer", "Various games").map(({ rule }) => rule)).toEqual(["broad", "vague"]);
    });
  });

  describe("about the team", () => {
    it.each([
      "We built 2 robots", "Built 2 robots for our class", "Noi am construit 2 roboți", "Noi ne-am întâlnit de 2 ori", "Noi toți, 2 ani", "Echipa noastră, 2 ani",
      "Clubul nostru, 2 ani",
    ])("are about all of %j", (text) => {
      for (const typed of variants(text)) expect(ideas(typed), typed).toEqual([{ rule: "team", field: "details", start: 0, end: typed.length, quote: "" }]);
    });
    it.each([
      "I", "I'm", "I’m", "I've", "I’ve", "My", "Me", "Myself", "Eu", "Mea", "Meu", "Mele", "Mei", "Singur", "Singură",
    ])("are not there with %j", (own) => {
      for (const typed of variants(own)) expect(ideaOf("team", `We built 2 robots. ${typed} wheels`), typed).toBeUndefined();
    });
  });

  describe("about a long sentence", () => {
    /** The idea with the sentence it is about. The mark at its end may belong to it. */
    const longOf = (text: string) => {
      const idea = ideaOf("long", text);
      return idea && { ...idea, sentence: text.slice(idea.start, idea.end).replace(/[.!?]$/, "") };
    };
    it("are there from 26 words on, with its first five", () => {
      expect(longOf(words(25))).toBeUndefined();
      expect(longOf(`${words(25)}.`)).toBeUndefined();
      expect(longOf(words(26))).toMatchObject({ start: 0, sentence: words(26) });
      for (const end of [".", "!", "?"]) {
        const text = `Short one. ${words(26)}${end} Another one.`;
        expect(longOf(text)).toMatchObject({ field: "details", start: 11, sentence: words(26) });
        expect(longOf(text)!.quote).toMatch(/^word1 word2 word3 word4 word5 ?…$/);
      }
    });
    it.each([".", "!", "?", "\n"])("know that %j ends one", (end) => expect(longOf(`${words(20)}${end}${end === "\n" ? "" : " "}Then ${words(20)}`)).toBeUndefined());
    it.each(["etc.", "Etc.", "ș.a.", "ş.a.", "s.a."])("know that %j ends none when a small letter follows", (short) => {
      for (const next of ["and", "în"]) {
        const text = `${words(13)} ${short} ${next} ${words(13)}`;
        expect(longOf(text), text).toMatchObject({ start: 0, sentence: text });
      }
      expect(longOf(`${words(13)} ${short} Then ${words(13)}`)).toBeUndefined();
    });
    it("know that a point with a letter or digit right after it ends none", () => {
      for (const inside of ["3.5", "example.com"]) {
        const text = `${words(13)} ${inside} ${words(13)}`;
        expect(longOf(text), inside).toMatchObject({ start: 0, sentence: text });
      }
    });
    it("are about the first one", () => expect(longOf(`${words(26)}. A${words(30)}.`)).toMatchObject({ start: 0, sentence: words(26) }));
  });

  describe("about a number", () => {
    const PLAIN = "Built a robot with some friends"; // six words
    const has = (text: string) => ideaOf("number", text) !== undefined;
    it("are about the whole text, from six words on", () => {
      expect(ideas(PLAIN)).toEqual([{ rule: "number", field: "details", start: 0, end: PLAIN.length, quote: "" }]);
      expect(ideas("Built a robot with friends")).toEqual([]);
    });
    it.each([
      "2", "1st", "2025", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen", "twenty", "thirty",
      "forty", "fifty", "sixty", "seventy", "eighty", "ninety", "a hundred", "hundreds", "a thousand", "thousands", "a dozen", "dozens", "once", "twice", "daily", "weekly", "monthly", "every day", "every week",
      "every month", "every Saturday", "every evening", "first", "second", "third", "half", "Monday",
      "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday", "Mondays", "Fridays", "Sundays", "unu", "una", "doi", "două", "trei", "patru", "cinci", "șase", "șapte", "opt", "nouă", "zece", "unsprezece", "doisprezece", "treisprezece", "paisprezece", "cincisprezece", "șaisprezece", "șaptesprezece", "optsprezece",
      "nouăsprezece", "douăzeci", "treizeci", "patruzeci", "cincizeci", "șaizeci", "șaptezeci", "optzeci", "nouăzeci", "zeci", "o sută", "sute", "mii", "în fiecare marți", "în fiecare dimineață", "primul", "prima", "întâi", "al doilea", "a doua", "jumătate", "luni",
      "marți", "miercuri", "joi", "vineri", "sâmbătă", "duminică", "lunea", "marțea", "miercurea", "joia", "vinerea", "sâmbăta", "duminica", "o dată", "zilnic", "săptămânal", "lunar", "în fiecare zi",
      "în fiecare săptămână", "în fiecare lună",
    ])("are not there with %j", (number) => {
      for (const typed of variants(number)) expect(has(`${PLAIN} ${typed} there`), typed).toBe(false);
    });
    it.each(["no one", "No one", "this one", "someone", "often", "everyone", "everywhere", "fiecare", "trein", "lunare", "secondary", "behalf", "sundae", "primar", "primărie", "joiner"])("do not take %j for one", (other) => expect(has(`${PLAIN} ${other} there`)).toBe(true));
    it.each([
      "Won first place at the county contest in the spring.", "Translated letters for a family from Ukraine on Fridays.", "I practise for half an hour before breakfast.",
      "Locul întâi la olimpiada județeană de istorie, primăvara trecută.", "Locul al doilea la concursul de recitare din oraș.", "Fac voluntariat la bibliotecă marțea și joia după ore.",
      "Mama lucrează mult, așa că gătesc eu cina de luni până vineri.", "Jumătate din clasă a venit la cercul pornit de mine.",
    ])("are not there for %j", (text) => expect(ideas(text)).toEqual([]));
    it("do not count one in another field", () => {
      expect(ideasOf("projects", entry("projects", { title: "Robot 2", start: "2025", end: "2026", details: PLAIN })).map(({ rule }) => rule)).toEqual(["number"]);
    });
  });

  it("stand by place in the text, then those about all of it", () => {
    expect(rules("We made various robots for the very best school")).toEqual(["vague", "empty", "team", "number"]);
    expect(rules("We made very good robots for various schools")).toEqual(["empty", "vague", "team", "number"]);
    const long = `We ${"built ".repeat(26)}`.trim();
    expect(rules(`Things. ${long}. It was organised.`)).toEqual(["vague", "long", "passive", "team", "number"]);
  });
  it("are at most five", () => {
    expect(rules("I was responsible for things. I helped with very motivated people. It was organised well.")).toEqual(["duty", "vague", "part", "empty", "claim"]);
    expect(rules("Am fost responsabil de lucruri. Am ajutat la concerte foarte mari. Sunt motivat. S-a organizat bine.")).toEqual(["duty", "vague", "part", "empty", "claim"]);
  });
  it("leave the entry as it is", () => {
    const given = Object.freeze(entry("projects", { details: "We made various things" }));
    expect(ideasOf("projects", given)).toEqual(ideasOf("projects", given));
  });
});
