import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ExplanationPanel } from "@/components/llm/ExplanationPanel";
import { setLanguage } from "@/i18n";
import { explainResults, type ExplainResultsResponse } from "@/services/llm";

vi.mock("@/services/llm", () => ({ explainResults: vi.fn() }));

type Explanation = ExplainResultsResponse;

const DISCLAIMER = "These are preference matches, not predictions of admission.";
const UNAVAILABLE = "The AI explanation is unavailable right now.";
const BUDGET_USED = "You have used this month's AI explanations.";

const explanation = (overrides: Partial<Explanation> = {}): Explanation => ({
  schema_version: "1",
  quiz_result_id: 12,
  method: "llm",
  fallback_reason: null,
  summary: { text: "Synthetic summary.", evidence_ids: ["uni.3.score.total"] },
  universities: [
    {
      rank: 1,
      university_id: 3,
      university_name: "Synthetic University Z",
      reasons: [{ text: "Synthetic reason.", evidence_ids: ["uni.3.score.total"] }],
      tradeoffs: [{ text: "Synthetic tradeoff.", evidence_ids: ["uni.3.fact.tuition_annual_eur"] }],
      missing_data: ["Synthetic missing tuition note."],
    },
    {
      rank: 2,
      university_id: null,
      university_name: "Synthetic University A",
      reasons: [],
      tradeoffs: [],
      missing_data: ["Synthetic removed university note."],
    },
  ],
  evidence: [
    {
      id: "uni.3.score.total",
      label: "Synthetic total score",
      value: "95 / 100",
      source: null,
      retrieved_at: null,
      verified: false,
    },
    {
      id: "uni.3.fact.tuition_annual_eur",
      label: "Synthetic annual tuition",
      value: "unknown",
      source: null,
      retrieved_at: null,
      verified: false,
    },
  ],
  ...overrides,
});

const requestExplanation = () =>
  fireEvent.click(screen.getByRole("button", { name: "Explain these results" }));

const findResultHeading = () => screen.findByRole("heading", { name: "Why these universities" });

const showExplanation = async (overrides: Partial<Explanation> = {}) => {
  vi.mocked(explainResults).mockResolvedValue(explanation(overrides));
  const { container } = render(<ExplanationPanel quizResultId={12} />);
  requestExplanation();
  await findResultHeading();
  return container;
};

describe("ExplanationPanel", () => {
  beforeEach(() => {
    vi.mocked(explainResults).mockReset();
  });

  it("requests nothing until the button is pressed", () => {
    render(<ExplanationPanel quizResultId={12} />);

    expect(screen.getByRole("button", { name: "Explain these results" })).toBeEnabled();
    expect(screen.getByText(DISCLAIMER)).toBeInTheDocument();
    expect(explainResults).not.toHaveBeenCalled();
  });

  it("announces loading and prevents a second request", () => {
    vi.mocked(explainResults).mockReturnValue(new Promise(() => {}));
    render(<ExplanationPanel quizResultId={12} />);

    requestExplanation();
    const button = screen.getByRole("button");
    fireEvent.click(button);

    expect(button).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent("Preparing your explanation…");
    expect(screen.getByText(DISCLAIMER)).toBeInTheDocument();
    expect(explainResults).toHaveBeenCalledTimes(1);
    expect(explainResults).toHaveBeenCalledWith(12);
  });

  it("moves focus to the heading once the explanation is loaded", async () => {
    await showExplanation();

    const heading = await findResultHeading();
    await waitFor(() => expect(heading).toHaveFocus());
    expect(screen.queryByText("Preparing your explanation…")).not.toBeInTheDocument();
  });

  it("shows every part of the explanation, with universities in the given order", async () => {
    const container = await showExplanation();

    for (const label of ["Why it fits", "Tradeoffs", "Missing information"]) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    }
    for (const text of [
      "Synthetic summary.",
      "Synthetic reason.",
      "Synthetic tradeoff.",
      "Synthetic missing tuition note.",
      "Synthetic removed university note.",
      DISCLAIMER,
    ]) {
      expect(container).toHaveTextContent(text);
    }
    expect(container.textContent).toMatch(/Synthetic University Z.*Synthetic University A/s);
  });

  it.each([
    ["llm", null, "Written by AI from your quiz results", null],
    ["deterministic", "disabled", "Generated from your match scores, without AI", null],
    ["deterministic", "insufficient_evidence", "Generated from your match scores, without AI", null],
    ["deterministic", "budget_exceeded", "Generated from your match scores, without AI", BUDGET_USED],
    ["deterministic", "provider_unavailable", "Generated from your match scores, without AI", UNAVAILABLE],
    ["deterministic", "invalid_output", "Generated from your match scores, without AI", UNAVAILABLE],
  ] as const)("labels a %s explanation with reason %s", async (method, fallback_reason, label, notice) => {
    await showExplanation({ method, fallback_reason });

    expect(screen.getByText(label)).toBeInTheDocument();
    for (const text of [BUDGET_USED, UNAVAILABLE]) {
      expect(screen.queryAllByText(text)).toHaveLength(text === notice ? 1 : 0);
    }
  });

  it("renders markup in the explanation as plain text", async () => {
    const markup = "<img src=x onerror=alert(1)><u>synthetic</u>";
    const [university] = explanation().universities;
    const container = await showExplanation({
      summary: { text: markup, evidence_ids: ["uni.3.score.total"] },
      universities: [
        {
          ...university,
          university_name: markup,
          reasons: [{ text: markup, evidence_ids: ["uni.3.score.total"] }],
          missing_data: [markup],
        },
      ],
    });

    expect(container.querySelectorAll("img, u")).toHaveLength(0);
    expect(container.textContent?.split(markup).length).toBeGreaterThanOrEqual(5);
  });

  it("reports an error and recovers with Try again", async () => {
    vi.mocked(explainResults)
      .mockRejectedValueOnce(new Error("Synthetic friendly message"))
      .mockResolvedValueOnce(explanation());
    render(<ExplanationPanel quizResultId={12} />);
    requestExplanation();

    expect(await screen.findByRole("alert")).toHaveTextContent(/\w/);
    expect(screen.getByText(DISCLAIMER)).toBeInTheDocument();
    expect(screen.queryByText("Preparing your explanation…")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));

    const heading = await findResultHeading();
    await waitFor(() => expect(heading).toHaveFocus());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(explainResults).toHaveBeenCalledTimes(2);
  });
});

describe("ExplanationPanel evidence", () => {
  const item = (id: string, label: string, value: string): Explanation["evidence"][number] => ({
    id,
    label,
    value,
    source: null,
    retrieved_at: null,
    verified: false,
  });

  const university = (rank: number, university_id: number | null, university_name: string) => ({
    rank,
    university_id,
    university_name,
    reasons: [],
    tradeoffs: [],
    missing_data: [],
  });

  // Not in display order, and with IDs that share a prefix (3 and 30).
  const evidence = [
    item("uni.30.fact.city", "City", "Synthetic City B"),
    item("uni.30.score.budget", "Budget score", "8 / 20"),
    item("uni.3.score.budget", "Budget score", "20 / 20"),
    item("uni.3.fact.city", "City", "Synthetic City A"),
    item("uni.3.fact.tuition_annual_eur", "Annual tuition (EUR)", "unknown"),
    item("profile.language_preference", "Preferred teaching language", "english_only"),
    item("profile.fields_of_interest", "Fields of interest", "arts_humanities, social_sciences"),
    item("profile.budget_level", "Budget level", "unknown"),
  ];
  const labels = [...new Set(evidence.map(({ label }) => label))];

  /**
   * The evidence as displayed: each heading after "What this is based on", with the rows
   * up to the next heading. It reads document order, so it does not depend on the markup.
   */
  const showEvidenceGroups = async (overrides: Partial<Explanation> = {}) => {
    const container = await showExplanation({
      universities: [
        university(1, 30, "Synthetic University Z"),
        university(2, null, "Synthetic Removed University"),
        university(3, 3, "Synthetic University A"),
      ],
      evidence,
      ...overrides,
    });
    const headings = screen.getAllByRole("heading");
    const start = headings.indexOf(screen.getByRole("heading", { name: "What this is based on" }));
    const groupHeadings = headings.slice(start + 1);
    expect(groupHeadings.length, "headings of evidence groups").toBeGreaterThan(0);

    return groupHeadings.map((heading, index, groups) => {
      const range = document.createRange();
      range.setStartAfter(heading);
      if (groups[index + 1]) range.setEndBefore(groups[index + 1]);
      else range.setEndAfter(container);
      const text = range.toString();
      const starts = labels
        .map((label) => text.indexOf(label))
        .filter((position) => position >= 0)
        .sort((a, b) => a - b);
      return {
        heading: heading.textContent,
        rows: starts.map((position, row) => text.slice(position, starts[row + 1])),
      };
    });
  };

  it("groups the evidence under the student's answers, then each catalog university by rank", async () => {
    const groups = await showEvidenceGroups();

    expect(groups.map(({ heading }) => heading)).toEqual([
      "Your answers",
      "Synthetic University Z",
      "Synthetic University A",
    ]);
  });

  it("lists every row under its own source", async () => {
    const [answers, first, second] = await showEvidenceGroups();

    expect(answers.rows).toHaveLength(3);
    expect(first.rows).toEqual([
      expect.stringMatching(/City.*Synthetic City B/),
      expect.stringMatching(/Budget score.*8 \/ 20/),
    ]);
    expect(second.rows).toEqual([
      expect.stringMatching(/Budget score.*20 \/ 20/),
      expect.stringMatching(/City.*Synthetic City A/),
      expect.stringMatching(/Annual tuition \(EUR\).*unknown/),
    ]);
  });

  it("labels only catalog facts as not verified", async () => {
    const rows = (await showEvidenceGroups()).flatMap((group) => group.rows);

    const labelled = rows.filter((row) => row.includes("Not verified"));
    expect(labelled).toHaveLength(3);
    for (const row of labelled) expect(row).toMatch(/^(City|Annual tuition)/);
    expect(screen.getAllByText("Not verified")).toHaveLength(3);
  });

  it("shows answers with spaces instead of option IDs", async () => {
    const [answers] = await showEvidenceGroups();
    const text = answers.rows.join(" ");

    expect(text).toMatch(/Preferred teaching language.*english only/);
    expect(text).toMatch(/Fields of interest.*arts humanities, social sciences/);
    expect(text).toMatch(/Budget level.*unknown/);
    expect(text).not.toContain("_");
  });

  it("shows only the answers when no university is still in the catalog", async () => {
    const groups = await showEvidenceGroups({
      method: "deterministic",
      fallback_reason: "insufficient_evidence",
      universities: [university(1, null, "Synthetic Removed University")],
      evidence: evidence.filter(({ id }) => id.startsWith("profile.")),
    });

    expect(groups.map(({ heading }) => heading)).toEqual(["Your answers"]);
  });
});

describe("ExplanationPanel in Romanian", () => {
  /** The panel's own English text (docs/contracts.md) that is still on screen. */
  const englishText = (container: HTMLElement) =>
    [
      "Explain these results",
      "Preparing your explanation",
      "Why these universities",
      "Why it fits",
      "Tradeoffs",
      "Missing information",
      "What this is based on",
      "Your answers",
      "Not verified",
      "Written by AI",
      "Generated from your match scores",
      "Try again",
      BUDGET_USED,
      UNAVAILABLE,
      DISCLAIMER,
    ].filter((text) => container.textContent?.includes(text));

  const switchToRomanian = () => act(() => setLanguage("ro"));

  beforeEach(() => {
    vi.mocked(explainResults).mockReset();
  });

  afterEach(() => act(() => setLanguage("en")));

  it("translates the idle and loading states", () => {
    vi.mocked(explainResults).mockReturnValue(new Promise(() => {}));
    const { container } = render(<ExplanationPanel quizResultId={12} />);

    switchToRomanian();
    expect(englishText(container)).toEqual([]);

    fireEvent.click(screen.getByRole("button", { name: /\w/ }));
    expect(screen.getByRole("status")).toHaveTextContent(/\w/);
    expect(englishText(container)).toEqual([]);
  });

  it.each([
    ["llm", null],
    ["deterministic", "budget_exceeded"],
    ["deterministic", "invalid_output"],
  ] as const)("translates a loaded %s explanation with reason %s without a new request", async (method, fallback_reason) => {
    const container = await showExplanation({ method, fallback_reason });

    switchToRomanian();

    expect(englishText(container)).toEqual([]);
    // Text written by the backend stays as it is.
    expect(container).toHaveTextContent("Synthetic summary.");
    expect(container).toHaveTextContent("Synthetic missing tuition note.");
    expect(explainResults).toHaveBeenCalledTimes(1);
  });

  it("translates the error state", async () => {
    vi.mocked(explainResults).mockRejectedValue(new Error("Synthetic message"));
    const { container } = render(<ExplanationPanel quizResultId={12} />);
    requestExplanation();
    await screen.findByRole("alert");

    switchToRomanian();

    expect(screen.getByRole("button", { name: /\w/ })).toBeInTheDocument();
    expect(englishText(container)).toEqual([]);
  });
});
