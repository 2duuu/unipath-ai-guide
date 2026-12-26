import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { PackageTier } from "@/lib/packages";
import Account from "@/pages/Account";
import { getPackageInfo } from "@/services/packages";

vi.mock("@/components/llm/ExplanationPanel", () => ({
  ExplanationPanel: ({ quizResultId }: { quizResultId: number }) => (
    <div data-testid="explanation-panel">{quizResultId}</div>
  ),
}));
vi.mock("@/components/layout/Navbar", () => ({ default: () => null }));
vi.mock("@/components/layout/Footer", () => ({ default: () => null }));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: { id: 1, username: "synthetic", email: "synthetic@example.test", name: null, is_verified: true },
    loading: false,
    isAuthenticated: true,
    logout: vi.fn(),
  }),
}));
vi.mock("@/services/api", () => {
  const result = (id: number, quiz_version: number) => ({
    id,
    quiz_version,
    quiz_type: "initial",
    main_match_field: `Synthetic match ${id}`,
    compatibility_score: 80,
    description: "Synthetic description",
    matched_universities: [],
    created_at: "2026-01-01T00:00:00",
  });
  return {
    getUserQuizResults: vi.fn().mockResolvedValue({ quiz_results: [result(12, 2), result(11, 1)] }),
    getUserQuizAttempts: vi.fn().mockResolvedValue({ quiz_attempts: [] }),
  };
});
vi.mock("@/services/invoices", () => ({ getUserInvoices: vi.fn().mockResolvedValue({ invoices: [] }) }));
vi.mock("@/services/packages", () => ({ getPackageInfo: vi.fn(), claimPackage: vi.fn() }));

const openSavedResults = async () => {
  render(
    <MemoryRouter>
      <Account />
    </MemoryRouter>,
  );
  // By position, because the tab names are being translated. Radix tabs open on mouse down.
  fireEvent.mouseDown(screen.getAllByRole("tab")[1], { button: 0 });
  await screen.findByText("Synthetic match 11");
  return screen.queryAllByTestId("explanation-panel").map((panel) => panel.textContent);
};

/** Explanations are free (docs/decisions/0028-free-explanations.md), so neither the package nor its features decide. */
describe("Account explanation panels", () => {
  beforeEach(() => {
    vi.mocked(getPackageInfo).mockReset();
  });

  it.each(Object.values(PackageTier))("shows one panel under each saved result to a student with %s", async (package_tier) => {
    vi.mocked(getPackageInfo).mockResolvedValue({ package_tier, features: [], purchased_at: null, expires_at: null });
    expect(await openSavedResults()).toEqual(["12", "11"]);
  });

  it("does not wait for the package", async () => {
    vi.mocked(getPackageInfo).mockReturnValue(new Promise(() => {}));
    expect(await openSavedResults()).toEqual(["12", "11"]);
  });

  it("shows the panels when the package cannot be loaded", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(getPackageInfo).mockRejectedValue(new Error("Synthetic"));
    expect(await openSavedResults()).toEqual(["12", "11"]);
  });
});
