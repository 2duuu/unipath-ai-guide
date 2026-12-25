/**
 * The grey description in the shared pop-up window has enough contrast, in the light and the dark colours
 * (docs/decisions/0024-document-checklist.md, "Pop-up windows"). Measured on the confirmation of "Track deadline".
 */
import { expect, test } from "@playwright/test";
import all from "../src/test/applicationsText.json" with { type: "json" };

for (const colours of ["light", "dark"] as const) {
  test(`the description of a pop-up window has a contrast of at least 4.5:1, ${colours}`, async ({ page }) => {
    const { track } = all.en;
    const username = `synthetic_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const account = await page.request.post("/api/auth/register", { data: { username, email: `${username}@example.com`, password: "synthetic-pass-1" } });
    const { access_token: token } = await account.json();
    await page.request.post("/api/user/claim-package", { data: { package_tier: "application_prep" }, headers: { Authorization: `Bearer ${token}` } });
    await page.addInitScript((value) => {
      localStorage.setItem("access_token", value);
      localStorage.setItem("unihub.language", "en");
    }, token);
    await page.goto("/universities");
    // The dark colours are defined, but the site has no switch for them yet.
    await page.evaluate((isDark) => document.documentElement.classList.toggle("dark", isDark), colours === "dark");
    await page.locator("h3.font-display").first().waitFor();
    const { universities } = await (await page.request.get("/api/universities")).json() as { universities: { name: string; programs: { name: string }[] }[] };
    const { name: university, programs: [{ name: program }] } = universities.find(({ programs }) => programs.length > 0)!;
    await page.getByRole("textbox").first().fill(university);
    await page.locator("h3.font-display").filter({ hasText: university }).first().waitFor();
    await page.getByRole("button", { name: "View details" }).first().click();
    await page.getByRole("button", { name: `${track.button}: ${program}, ${university}`, exact: true }).click();
    const dialog = page.getByRole("dialog", { name: track.question });
    const description = dialog.getByText(`${program}, ${university}`, { exact: true });
    await expect(description).toBeVisible();
    await expect(dialog).toHaveAccessibleDescription(`${program}, ${university}`);
    await dialog.evaluate((element) => Promise.all(element.getAnimations({ subtree: true }).map(({ finished }) => finished)));

    const contrast = await description.evaluate((element) => {
      const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
      /** What is seen when these colours lie on each other, the lowest one first. */
      const blend = (colors: string[]) => {
        context.clearRect(0, 0, 1, 1);
        for (const color of colors) {
          context.fillStyle = color;
          context.fillRect(0, 0, 1, 1);
        }
        return [...context.getImageData(0, 0, 1, 1).data];
      };
      const backgrounds: string[] = [];
      let opacity = 1;
      for (let each: Element | null = element; each; each = each.parentElement) {
        const style = getComputedStyle(each);
        backgrounds.unshift(style.backgroundColor);
        opacity *= Number(style.opacity);
        if (each.getAttribute("role") === "dialog") break;
      }
      const luminance = ([red, green, blue]: number[]) => {
        const [r, g, b] = [red, green, blue].map((value) => {
          const part = value / 255;
          return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const background = blend(backgrounds);
      const text = blend([...backgrounds, getComputedStyle(element).color]);
      const [high, low] = [luminance(text), luminance(background)].sort((a, b) => b - a);
      return { ratio: (high + 0.05) / (low + 0.05), isOpaque: background[3] === 255 && opacity === 1, background };
    });
    expect(contrast.isOpaque).toBe(true);
    // The right colours were measured.
    expect(contrast.background[0] < 128).toBe(colours === "dark");
    expect(contrast.ratio).toBeGreaterThanOrEqual(4.5);
  });
}
