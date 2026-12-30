/**
 * What the independent check of the cost calculator found (docs/decisions/0036-cost-calculator.md, "Page" and "The files").
 * Everything is real except HTTP and the clock.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fireEvent, waitFor } from "@testing-library/react";
import { resetClock } from "@/test/applications";
import { textOf } from "@/test/quizResults";
import { switchTo } from "@/test/quizV2";
import { pdfText, readPdf, squash } from "@/test/readFiles";
import { catchDownloads, main, page, resetDownloads, type Download } from "@/test/training";
import {
  COST_TEXT, EXAMPLE, TEST_DATA, costAccount, costGroup, field, fromRecords, openSaved, paid, press, signedIn, startClock, totalRegion, withCosts,
} from "@/test/costs";

vi.setConfig({ testTimeout: 30_000 });
const text = COST_TEXT.en;
let downloads: Download[];
beforeEach(() => {
  startClock();
  signedIn();
  downloads = catchDownloads();
});
afterEach(() => {
  resetClock();
  resetDownloads();
});

it("moves the focus to the price of the trip home when a test university has none", async () => {
  costAccount.testData = TEST_DATA;
  await openSaved(fromRecords("test-7"));
  await press(text.costs.travel_home);
  expect(field(text.amount, costGroup(text.costs.travel_home))).toHaveFocus();
});

it("names every amount without a rate, also a deposit that is paid back", async () => {
  await openSaved(withCosts({
    rent: paid("month", 1000, { currency: "SEK" }), deposit: paid("once", 800, { currency: "CHF", refundable: true }),
  }));
  const notConverted = textOf(totalRegion()).split(text.notConverted)[1].split(text.missing)[0];
  expect(notConverted).toContain("SEK");
  expect(notConverted).toContain("CHF");
});

it("shows the other costs of the country when the test data was switched off", async () => {
  await openSaved({ ...fromRecords("test-1"), program: "Synthetic program", country: "DE" });
  expect(textOf(main())).toContain(text.alsoPay.replace("{country}", text.germany));
});

it("makes a file in one language when the student changes it meanwhile", async () => {
  await openSaved({ ...EXAMPLE, program: "Robotics" });
  fireEvent.click(page().getByRole("button", { name: text.files.pdf }));
  await switchTo("ro");
  await waitFor(() => expect(downloads).toHaveLength(1), { timeout: 10_000 });
  const whole = pdfText(await readPdf(new Uint8Array(await downloads[0].blob.arrayBuffer())));
  const found = (["en", "ro"] as const).filter((language) =>
    [COST_TEXT[language].files.heading, COST_TEXT[language].split.title].some((part) => whole.includes(squash(part))));
  expect(found, "languages in the file").toHaveLength(1);
});
