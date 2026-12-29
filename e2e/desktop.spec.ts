import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { createTrip, expect, test } from "./fixtures";

test.beforeEach(async ({ request }) => {
  const { storage, trips } = await (await request.get("/api/trips")).json();
  // Deletes everything it finds, so only ever in the tests' own folder on this computer.
  expect(storage).toBe("local");
  for (const { id } of trips) await request.delete(`/api/trips/${id}`);
});

const TRIP = { destination: "Lisbon", name: "Lisbon weekend", days: 3 };

const day = (page: Page, n: number) => page.locator("section.column").filter({ has: page.getByText(`Day ${n}`, { exact: false }) }).first();

async function addCard(page: Page, dayNumber: number, title: string) {
  await day(page, dayNumber).getByRole("button", { name: "Add a card" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Add to trip" });
  await dialog.getByLabel("Title").fill(title);
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toBeHidden();
}

test("a new trip is saved on the computer, not only in the browser", async ({ page, request }) => {
  await page.goto("/");
  await createTrip(page, TRIP);
  await expect(page).toHaveURL(/\/trip\?id=/);
  await addCard(page, 1, "Belém Tower");
  await expect(day(page, 1).getByRole("article")).toContainText("Belém Tower");

  await expect
    .poll(async () => JSON.stringify((await (await request.get("/api/trips")).json()).trips))
    .toContain(TRIP.name);
  await expect
    .poll(async () => {
      const id = new URL(page.url()).searchParams.get("id");
      return JSON.stringify(await (await request.get(`/api/trips/${id}`)).json());
    })
    .toContain("Belém Tower");

  // Another browser, with nothing of its own, gets the trip from the computer.
  await page.evaluate(() => localStorage.clear());
  await page.goto("/");
  await page.getByRole("link", { name: TRIP.name }).click();
  await expect(day(page, 1).getByRole("article")).toContainText("Belém Tower");
});

test("a card dropped on another day in the list moves there", async ({ page }) => {
  await page.goto("/");
  await createTrip(page, TRIP);
  await addCard(page, 1, "Oceanarium");

  const secondDay = page.getByRole("navigation", { name: "Days" }).locator(".rail-day").nth(1);
  const from = (await day(page, 1).getByRole("article").boundingBox())!;
  const to = (await secondDay.boundingBox())!;
  await page.mouse.move(from.x + 40, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 15 });
  await expect(secondDay).toHaveClass(/drop/);
  await page.mouse.up();

  await expect(secondDay).toContainText("Oceanarium");
  await page.reload();
  await secondDay.click();
  await expect(day(page, 2).getByRole("article")).toContainText("Oceanarium");
});

test("an exported trip can be imported again", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Try ›/ }).click();
  await expect(page.getByRole("article").first()).toBeVisible();
  await page.getByRole("button", { name: "Export" }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("menuitem", { name: /JSON/ }).click();
  const file = await (await download).path();
  const { name } = JSON.parse(await readFile(file, "utf8")) as { name: string };

  await page.goto("/");
  await page.locator('input[type="file"]').setInputFiles({ name: "trip.json", mimeType: "application/json", buffer: await readFile(file) });
  await expect(page).toHaveURL(/\/trip\?id=/);
  await expect(page.getByRole("article").first()).toBeVisible();
  await page.goto("/");
  await expect(page.locator(".trip-tile", { hasText: name })).toHaveCount(2);
});

test("a file that is not a trip is refused", async ({ page }) => {
  await page.goto("/");
  // The button only shows once the app is running.
  await expect(page.getByRole("button", { name: "Import trip file" })).toBeVisible();
  await page.locator('input[type="file"]').setInputFiles({ name: "x.json", mimeType: "application/json", buffer: Buffer.from("not json") });
  await expect(page.getByText("This file is not a TripDeck trip.")).toBeVisible();
  await expect(page).toHaveURL("/");
});

test("the emergency card keeps a policy typed in, and counts what is left", async ({ page }) => {
  await page.goto("/");
  await createTrip(page, { destination: "Lisbon, Portugal", name: "Lisbon weekend", days: 2 });
  await page.getByRole("button", { name: /^Emergency card/ }).click();
  const card = page.getByRole("dialog", { name: /^Emergency card/ });
  // 112 is known in the EU; the embassy and the insurance are not.
  await expect(card).toContainText("112");
  await expect(card).toContainText("2 to fill in");
  await card.getByRole("button", { name: "Add: Insurance" }).click();
  const edit = page.getByRole("dialog", { name: "Insurance" });
  await edit.getByLabel("Policy number").fill("DEMO-1234");
  await edit.getByLabel("24-hour phone").fill("call us");
  await edit.getByRole("button", { name: "Save", exact: true }).click();
  await expect(edit.getByRole("alert")).toBeVisible();
  await edit.getByLabel("24-hour phone").fill("+48 22 000 00 00");
  await edit.getByRole("button", { name: "Save", exact: true }).click();
  await expect(card).toContainText("DEMO-1234");
  await expect(card).toContainText("1 to fill in");
});
