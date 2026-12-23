import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { PackageFeature, PackageTier } from "@/lib/packages";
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
  const result = (id: number) => ({
    id,
    quiz_type: "initial",
    main_match_field: `Synthetic match ${id}`,
    compatibility_score: 80,
    description: "Synthetic description",
    matched_universities: [],
    created_at: "2026-01-01T00:00:00",
  });
  return {
    getUserQuizResults: vi.fn().mockResolvedValue({ quiz_results: [result(12), result(11)] }),
    getUserQuizAttempts: vi.fn().mockResolvedValue({ quiz_attempts: [] }),
  };
});
vi.mock("@/services/invoices", () => ({ getUserInvoices: vi.fn().mockResolvedValue({ invoices: [] }) }));
vi.mock("@/services/packages", () => ({ getPackageInfo: vi.fn(), claimPackage: vi.fn() }));

const openSavedResults = async (package_tier: PackageTier, features: PackageFeature[]) => {
  vi.mocked(getPackageInfo).mockResolvedValue({ package_tier, features, purchased_at: null, expires_at: null });
  render(
    <MemoryRouter>
      <Account />
    </MemoryRouter>,
  );
  // By position, because the tab names are being translated. Radix tabs open on mouse down.
  fireEvent.mouseDown(screen.getAllByRole("tab")[1], { button: 0 });
  await screen.findByText("Synthetic match 11");
};

describe("Account explanation panels", () => {
  beforeEach(() => {
    vi.mocked(getPackageInfo).mockReset();
  });

  it("shows one panel under each saved result when the package has ranked recommendations", async () => {
    await openSavedResults(PackageTier.DECISION_CLARITY, [PackageFeature.RANKED_RECOMMENDATIONS]);

    const panels = await screen.findAllByTestId("explanation-panel");
    expect(panels.map((panel) => panel.textContent)).toEqual(["12", "11"]);
  });

  it.each([
    [PackageTier.FREE, [PackageFeature.BASIC_QUIZ]],
    [PackageTier.DECISION_CLARITY, [PackageFeature.PDF_SUMMARY]],
  ])("shows no panel to a %s package without the feature", async (tier, features) => {
    await openSavedResults(tier, features);

    expect(screen.queryByTestId("explanation-panel")).not.toBeInTheDocument();
  });
});
