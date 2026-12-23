/**
 * BUG-CHECKOUT-1: the package checkout page must never crash because of its
 * query parameters. Unknown or missing `package` values send the student to
 * the packages page; an unknown `from` value is treated as if it were absent.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { PackageTier } from "@/lib/packages";
import { ROUTES } from "@/lib/routes";
import { en } from "@/i18n/en";
import PackageCheckout from "@/pages/PackageCheckout";
import { getPackageInfo } from "@/services/packages";

vi.mock("@/components/layout/Navbar", () => ({ default: () => null }));
vi.mock("@/components/layout/Footer", () => ({ default: () => null }));
vi.mock("@/services/packages", () => ({ getPackageInfo: vi.fn(), claimPackage: vi.fn() }));

const t = en.checkout;

const renderCheckout = (search: string) =>
  render(
    <MemoryRouter initialEntries={[`${ROUTES.checkout}${search}`]}>
      <Routes>
        <Route path={ROUTES.checkout} element={<PackageCheckout />} />
        <Route path={ROUTES.packages} element={<div data-testid="packages-page" />} />
      </Routes>
    </MemoryRouter>,
  );

/** Waits until the mocked package lookup has resolved and the page settled. */
const settle = async () => {
  await waitFor(() => expect(getPackageInfo).toHaveBeenCalled());
  await screen.findByText(t.total);
};

describe("PackageCheckout query parameters", () => {
  beforeEach(() => {
    vi.mocked(getPackageInfo).mockReset();
    vi.mocked(getPackageInfo).mockResolvedValue({
      package_tier: PackageTier.FREE,
      features: [],
      purchased_at: null,
      expires_at: null,
    });
  });

  describe("unknown or missing package", () => {
    it.each([
      ["an unknown tier", "?package=x"],
      ["a tier in the wrong case", "?package=FREE"],
      ["an empty value (regression guard)", "?package="],
      ["an object prototype key", "?package=toString"],
      ["the prototype accessor", "?package=__proto__"],
      ["an unknown tier with a valid from", "?package=x&from=free"],
      ["no package (regression guard)", ""],
      ["only a from value (regression guard)", "?from=free"],
    ])("sends the student to the packages page for %s", async (_label, search) => {
      renderCheckout(search);

      expect(await screen.findByTestId("packages-page")).toBeInTheDocument();
      expect(screen.queryByText(t.total)).not.toBeInTheDocument();
    });
  });

  describe("valid package with an unknown from (regression guards: current code already ignores it)", () => {
    it.each(["x", "FREE", "", "toString"])(
      "renders a plain purchase when from=%j",
      async (from) => {
        const { container } = renderCheckout(`?package=${PackageTier.DECISION_CLARITY}&from=${from}`);
        await settle();

        expect(screen.queryByText(t.upgradeLabel)).not.toBeInTheDocument();
        expect(screen.queryByText(t.warningLabel)).not.toBeInTheDocument();
        expect(screen.queryByText(t.newFeaturesTitle)).not.toBeInTheDocument();
        expect(screen.queryByText(t.lostFeaturesTitle)).not.toBeInTheDocument();
        expect(screen.getByText(t.summaryTitle.default)).toBeInTheDocument();
        expect(screen.getByText("€36.30")).toBeInTheDocument();
        const withUnknownFrom = container.textContent;

        // The visible page must match the same package without a from value
        // (markup is not compared because animation styles differ per render).
        const { container: plain } = renderCheckout(`?package=${PackageTier.DECISION_CLARITY}`);
        await waitFor(() => expect(plain.textContent).toContain(t.total));
        expect(withUnknownFrom).toBe(plain.textContent);
      },
    );
  });

  describe("valid package with a valid from (regression guards)", () => {
    it("shows the upgrade state from the free tier to a paid tier at full price", async () => {
      renderCheckout(`?package=${PackageTier.DECISION_CLARITY}&from=${PackageTier.FREE}`);
      await settle();

      expect(screen.getByText(t.upgradeLabel)).toBeInTheDocument();
      expect(
        screen.getByText(t.upgradeNotice("Academic Orientation", "Decision & Clarity")),
      ).toBeInTheDocument();
      expect(screen.getByText(t.summaryTitle.upgrade)).toBeInTheDocument();
      expect(screen.getByText("€36.30")).toBeInTheDocument();
    });

    it("shows the upgrade state between paid tiers with the price difference", async () => {
      renderCheckout(`?package=${PackageTier.APPLICATION_PREP}&from=${PackageTier.DECISION_CLARITY}`);
      await settle();

      expect(screen.getByText(t.upgradeLabel)).toBeInTheDocument();
      expect(screen.getByText("€84.70")).toBeInTheDocument();
      expect(screen.getByText(t.priceBreakdown("121", "36.30"))).toBeInTheDocument();
      expect(screen.getByText(t.payDifference)).toBeInTheDocument();
    });

    it("shows the downgrade state from a higher tier", async () => {
      renderCheckout(`?package=${PackageTier.DECISION_CLARITY}&from=${PackageTier.GUIDED_SUPPORT}`);
      await settle();

      expect(screen.getByText(t.warningLabel)).toBeInTheDocument();
      expect(
        screen.getByText(t.downgradeNotice("Guided Application Support", "Decision & Clarity")),
      ).toBeInTheDocument();
      expect(screen.getByText(t.summaryTitle.downgrade)).toBeInTheDocument();
      expect(screen.getByText(t.downgradeIsFree)).toBeInTheDocument();
      expect(screen.queryByText(t.upgradeLabel)).not.toBeInTheDocument();
    });
  });
});
