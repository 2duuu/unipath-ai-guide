/**
 * The quiz page keeps the quiz profile token in memory, sends it with the full quiz and
 * feedback, and explains an expired session (docs/decisions/0007-quiz-profile-tokens.md).
 *
 * The page and API client are real; only the HTTP layer is fake.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { AxiosError, type InternalAxiosRequestConfig } from "axios";

vi.mock("@/components/layout/Navbar", () => ({ default: () => null }));
vi.mock("@/components/layout/Footer", () => ({ default: () => null }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: null }) }));

const TOKEN = "synthetic.profile.token";
const EXPIRED = "This quiz session is invalid or has expired";
const QUESTIONS = "/api/questions/extended";
const SUBMIT = "/api/submit/extended";
const FEEDBACK = "/api/feedback";
const COMMENT = "Synthetic comment";

const question = (id: string) => ({ id, type: "choice", field: id, question: `Synthetic ${id}?`, options: ["first_option"] });
const match = (reasoning: string) => ({
  university_name: "Example University", location: "Testville", match_score: 80, match_type: "target",
  reasoning, tuition_annual: 1000, acceptance_rate: 0.5, strong_programs: ["stem"], size: "large",
  description: "Synthetic",
});
const SUCCESS: Record<string, unknown> = {
  "/api/questions/initial": { questions: [question("quick")] },
  "/api/submit/initial": {
    profile_id: 1, profile_token: TOKEN, match_type: "university", matches: [match("Synthetic quick result")],
  },
  [QUESTIONS]: { questions: [question("full")] },
  [SUBMIT]: { profile_id: 1, match_type: "program", matches: [match("Synthetic full result")] },
  [FEEDBACK]: { status: "success" },
};

let sent: InternalAxiosRequestConfig[];
let failure: { url: string; status: number; detail: string } | undefined;
/** Every value written to localStorage or sessionStorage, even if removed later. */
let stored: string[];

beforeEach(() => {
  localStorage.clear();
  sent = [];
  stored = [];
  failure = undefined;
  vi.stubGlobal("alert", vi.fn());
  vi.stubGlobal("scrollTo", vi.fn());
  const setItem = Storage.prototype.setItem;
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
    stored.push(value);
    setItem.call(this, key, value);
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function Location() {
  const { pathname, search, hash } = useLocation();
  return <output data-testid="location">{pathname + search + hash}</output>;
}

async function renderQuiz(language = "en") {
  localStorage.setItem("unihub.language", language);
  vi.resetModules();
  const { initLanguage, getCopy } = await import("@/i18n");
  initLanguage();
  const { default: api } = await import("@/services/api");
  const { default: Quiz } = await import("./Quiz");
  const { ROUTES } = await import("@/lib/routes");
  api.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
    sent.push(config);
    if (failure?.url === config.url) {
      const response = { status: failure.status, data: { detail: failure.detail }, statusText: "", headers: {}, config };
      throw new AxiosError(`Status ${failure.status}`, undefined, config, null, response);
    }
    return { status: 200, data: SUCCESS[config.url ?? ""], statusText: "", headers: {}, config };
  };
  render(
    <MemoryRouter initialEntries={[ROUTES.quiz]}>
      <Location />
      <Routes>
        <Route path={ROUTES.quiz} element={<Quiz />} />
        <Route path="*" element={null} />
      </Routes>
    </MemoryRouter>,
  );
  await screen.findByText("Synthetic quick?");
  return getCopy().quiz;
}

type Copy = Awaited<ReturnType<typeof renderQuiz>>;
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const option = () => screen.getByRole("button", { name: "FIRST OPTION" });

async function finishQuickQuiz(copy: Copy) {
  fireEvent.click(option());
  click(copy.submit);
  await screen.findByText("Synthetic quick result");
}

async function startFullQuiz(copy: Copy) {
  await finishQuickQuiz(copy);
  click(copy.takeExtended);
  await screen.findByText("Synthetic full?");
}

/** The three requests that need the token: how to send each, and what must stay on screen. */
const REQUESTS = [
  {
    url: QUESTIONS,
    send: async (copy: Copy) => {
      await finishQuickQuiz(copy);
      click(copy.takeExtended);
    },
    expectKept: () => expect(screen.getByText("Synthetic quick result")).toBeInTheDocument(),
  },
  {
    url: SUBMIT,
    send: async (copy: Copy) => {
      await startFullQuiz(copy);
      fireEvent.click(option());
      click(copy.submit);
    },
    expectKept: () => {
      expect(screen.getByText("Synthetic full?")).toBeInTheDocument();
      expect(option()).toHaveClass("selected");
    },
  },
  {
    url: FEEDBACK,
    send: async (copy: Copy) => {
      await finishQuickQuiz(copy);
      click(copy.giveFeedback);
      click(copy.feedback.star(4));
      click(copy.feedback.yes);
      fireEvent.change(screen.getByRole("textbox"), { target: { value: COMMENT } });
      click(copy.feedback.submit);
    },
    expectKept: () => {
      expect(screen.getByRole("textbox")).toHaveValue(COMMENT);
      expect(document.querySelectorAll(".star.filled")).toHaveLength(4);
    },
  },
];

const requestsTo = (url: string) => sent.filter((config) => config.url === url);

describe("quiz profile token", () => {
  it.each(REQUESTS)("is sent with $url, without a profile_id", async ({ url, send }) => {
    await send(await renderQuiz());

    await waitFor(() => expect(requestsTo(url)).toHaveLength(1));
    const [config] = requestsTo(url);
    expect(config.headers.get("X-Quiz-Profile-Token")).toBe(TOKEN);
    expect(JSON.stringify([config.params, config.data])).not.toContain("profile_id");
  });

  it("is never stored or put in a URL, even when the quiz is kept until sign-in", async () => {
    const copy = await renderQuiz();
    await startFullQuiz(copy);
    fireEvent.click(option());
    click(copy.submit);
    await screen.findByText("Synthetic full result");
    click(copy.saveFull);
    await waitFor(() => expect(screen.getByTestId("location")).toHaveTextContent("redirect=quiz-save"));

    expect(requestsTo(SUBMIT)[0].headers.get("X-Quiz-Profile-Token")).toBe(TOKEN);
    expect(localStorage.getItem("pendingQuizSave")).not.toBeNull();
    expect(stored.filter((value) => value.includes(TOKEN))).toEqual([]);
    expect(screen.getByTestId("location")).not.toHaveTextContent(TOKEN);
    for (const { url, params } of sent) expect(JSON.stringify([url, params])).not.toContain(TOKEN);
  });
});

describe.each(REQUESTS)("when $url fails", ({ url, send, expectKept }) => {
  const showExpired = async (language: string) => {
    failure = { url, status: 403, detail: EXPIRED };
    await send(await renderQuiz(language));
    const alert = await screen.findByRole("alert");
    expectKept();
    expect(screen.queryByText(EXPIRED)).not.toBeInTheDocument();
    return alert.textContent ?? "";
  };

  it("with 403, says that the session expired and keeps what the student entered", async () => {
    const message = await showExpired("en");
    expect(message).toMatch(/expired/i);
    expect(message).toMatch(/quick quiz/i);
  });

  it("with 403, says so in Romanian too", async () => {
    const message = await showExpired("ro");
    expect(message).toMatch(/\p{L}{3}/u);
    expect(message).not.toMatch(/expired|session|quick quiz/i);
  });

  it.each([404, 500])("with %i, shows the server's message as before", async (status) => {
    failure = { url, status, detail: "Synthetic failure" };
    await send(await renderQuiz());

    expect(await screen.findByText("Synthetic failure")).toBeInTheDocument();
    expect(screen.queryByText(/expired/i)).not.toBeInTheDocument();
  });
});

it("a 403 from the quick quiz is not reported as an expired session", async () => {
  failure = { url: "/api/submit/initial", status: 403, detail: "Synthetic failure" };
  const copy = await renderQuiz();
  fireEvent.click(option());
  click(copy.submit);

  expect(await screen.findByText("Synthetic failure")).toBeInTheDocument();
  expect(screen.queryByText(/expired/i)).not.toBeInTheDocument();
});
