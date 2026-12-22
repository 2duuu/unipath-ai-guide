/**
 * The quiz shows question text and option labels supplied by the backend
 * in the current language, and fetches the questions again when the
 * student switches language mid-quiz, keeping their answers and position.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, act, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const getInitialQuestions = vi.fn();

vi.mock("@/services/api", () => ({
  getInitialQuestions: (...args: unknown[]) => getInitialQuestions(...args),
  submitInitialQuiz: vi.fn(),
  getExtendedQuestions: vi.fn(),
  submitExtendedQuiz: vi.fn(),
  submitFeedback: vi.fn(),
  saveQuizAttempt: vi.fn(),
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@/components/layout/Navbar", () => ({ default: () => null }));
vi.mock("@/components/layout/Footer", () => ({ default: () => null }));

// Synthetic questions shaped like the backend response (ids, options, labels, descriptions).
const QUESTIONS = {
  en: [
    {
      id: "program_duration", type: "choice", field: "program_duration",
      question: "What type of degree program are you interested in?",
      options: ["bachelor", "master"],
      // Labels differ from the option ids, so the test proves labels are used.
      labels: { bachelor: "undergraduate", master: "postgraduate" },
      descriptions: { bachelor: "Bachelor's degree", master: "Master's degree" },
    },
    {
      id: "career_focus", type: "choice", field: "career_focus",
      question: "What do you want to do after graduation?",
      options: ["industry"], labels: { industry: "industry" }, descriptions: { industry: "Work in companies" },
    },
  ],
  ro: [
    {
      id: "program_duration", type: "choice", field: "program_duration",
      question: "Ce tip de program de studii te interesează?",
      options: ["bachelor", "master"],
      labels: { bachelor: "licență", master: "master" },
      descriptions: { bachelor: "Studii de licență", master: "Studii de master" },
    },
    {
      id: "career_focus", type: "choice", field: "career_focus",
      question: "Ce vrei să faci după absolvire?",
      options: ["industry"], labels: { industry: "industrie" }, descriptions: { industry: "Să lucrez în companii" },
    },
  ],
};

beforeEach(() => {
  localStorage.clear();
  getInitialQuestions.mockReset();
});

async function renderQuiz() {
  vi.resetModules();
  const i18n = await import("@/i18n");
  i18n.initLanguage();
  getInitialQuestions.mockImplementation(async () => ({ questions: QUESTIONS[i18n.getLanguage()] }));
  const { default: Quiz } = await import("./Quiz");
  render(
    <MemoryRouter>
      <Quiz />
    </MemoryRouter>,
  );
  await screen.findByText(QUESTIONS.en[0].question);
  return i18n;
}

describe("quiz language", () => {
  it("shows the option labels supplied by the backend", async () => {
    await renderQuiz();
    expect(screen.getByText("UNDERGRADUATE")).toBeInTheDocument();
    expect(screen.queryByText("BACHELOR")).not.toBeInTheDocument();
    expect(screen.getByText("Bachelor's degree")).toBeInTheDocument();
  });

  it("reloads the questions in Romanian and keeps answers and position", async () => {
    const i18n = await renderQuiz();
    fireEvent.click(screen.getByText("UNDERGRADUATE"));
    fireEvent.click(screen.getByRole("button", { name: /Next/ }));
    await screen.findByText(QUESTIONS.en[1].question);

    await act(async () => {
      i18n.setLanguage("ro");
    });
    await screen.findByText("Ce vrei să faci după absolvire?");
    expect(getInitialQuestions).toHaveBeenCalledTimes(2);
    expect(screen.getByText("INDUSTRIE")).toBeInTheDocument();
    expect(screen.getByText("Întrebarea 2 din 2")).toBeInTheDocument();

    // Going back shows the earlier answer still selected, now in Romanian.
    fireEvent.click(screen.getByRole("button", { name: /Înapoi/ }));
    await waitFor(() => expect(screen.getByText("LICENȚĂ").closest("button")).toHaveClass("selected"));
  });

  it("keeps the current questions if reloading in the new language fails", async () => {
    const i18n = await renderQuiz();
    getInitialQuestions.mockRejectedValueOnce(new Error("network down"));
    await act(async () => {
      i18n.setLanguage("ro");
    });
    await waitFor(() => expect(getInitialQuestions).toHaveBeenCalledTimes(2));
    expect(screen.getByText(QUESTIONS.en[0].question)).toBeInTheDocument();
    expect(screen.queryByText("network down")).not.toBeInTheDocument();
  });
});
