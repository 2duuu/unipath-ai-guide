import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ExplanationPanel } from "@/components/llm/ExplanationPanel";
import { explainResults } from "@/services/llm";

vi.mock("@/services/llm", () => ({ explainResults: vi.fn() }));

type Explanation = Awaited<ReturnType<typeof explainResults>>;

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

  it("shows the evidence as not verified, and a missing value as unknown", async () => {
    const container = await showExplanation();

    expect(container).toHaveTextContent("95 / 100");
    expect(container).toHaveTextContent(/Synthetic annual tuition.*unknown/i);
    expect(screen.getAllByText(/not verified/i)).toHaveLength(2);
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
