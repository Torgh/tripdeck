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

test("people added on a card split its day, and are in the trip settings", async ({ page }) => {
  await page.goto("/");
  await createTrip(page, TRIP);
  await day(page, 1).getByRole("button", { name: "Add a card" }).first().click();
  const card = page.getByRole("dialog", { name: "Add to trip" });
  await card.getByLabel("Title").fill("Morning yoga");
  await card.getByRole("button", { name: "Add a person" }).click();
  const name = card.getByRole("textbox", { name: "Name", exact: true });
  await name.fill("Ala");
  await name.press("Enter");
  // One person cannot split up.
  await expect(card.getByRole("button", { name: "Ala" })).toBeDisabled();
  await name.fill("ala");
  await expect(card.getByRole("alert")).toBeVisible();
  await name.fill("Tomek");
  await name.press("Enter");
  await card.getByRole("button", { name: "Ala" }).click();
  await card.getByRole("button", { name: "Save", exact: true }).click();
  await expect(card).toBeHidden();
  await expect(day(page, 1).getByRole("button", { name: "Tomek" })).toBeVisible();

  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Trip settings" }).click();
  const settings = page.getByRole("dialog", { name: "Trip settings" });
  // Ala has a card of her own already, Tomek nothing.
  await expect(settings.getByRole("button", { name: "Remove Tomek" })).toBeVisible();
  await expect(settings.getByRole("button", { name: "Remove Ala" })).toHaveCount(0);
  await settings.getByRole("button", { name: "Change the name: Tomek" }).click();
  await settings.getByLabel("Change the name: Tomek").fill("Tom");
  await settings.getByLabel("Change the name: Tomek").press("Enter");
  // A name left in the field is saved too.
  await settings.getByRole("button", { name: "Add a person" }).click();
  await settings.getByRole("textbox", { name: "Name", exact: true }).fill("Ola");
  await settings.getByRole("button", { name: "Save", exact: true }).click();
  await expect(settings).toBeHidden();
  await expect(day(page, 1).getByRole("button", { name: "Tom", exact: true })).toBeVisible();
  await expect(day(page, 1).getByRole("button", { name: "Ola" })).toBeVisible();
});

test("a to-do of one's own is added, ticked off and taken back", async ({ page }) => {
  await page.goto("/");
  await createTrip(page, TRIP);
  await page.getByRole("button", { name: "To sort out" }).click();
  const dialog = page.getByRole("dialog", { name: "To sort out" });
  await dialog.getByPlaceholder(/./).first().fill("Buy a SIM card");
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  await dialog.getByRole("checkbox", { name: "Buy a SIM card" }).click();
  await dialog.locator(".tasks-done summary").click();
  await expect(dialog.locator(".tasks-done")).toContainText("Buy a SIM card");
  await dialog.getByRole("checkbox", { name: "Buy a SIM card" }).click();
  await expect(dialog.locator(".tasks-done")).toBeHidden();
});

test("routes that never come leave the browser free for the rest", async ({ page }) => {
  let asked = 0;
  await page.route("**/api/route", () => void asked++); // never answered
  await page.goto("/");
  await page.getByRole("button", { name: /Try ›/ }).click();
  await expect.poll(() => asked).toBeGreaterThan(0);
  await page.waitForTimeout(500);
  // A browser has six connections to one server.
  expect(asked).toBeLessThanOrEqual(2);
});

test("settings fit a narrow window and say which version this is", async ({ page }) => {
  await page.route("https://api.github.com/**", (route) => route.fulfill({ json: { tag_name: "99.0.0" } }));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "About" })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);

  // A copy without git tags, as on CI, has no version to show.
  const version = page.locator(".app-version");
  if (await version.count()) {
    await expect(version).toContainText(/TripDeck \d+\.\d+\.\d+/);
    await expect(version.getByRole("link", { name: "Version 99.0.0 is out" })).toBeVisible();
  }
});

test("without a Google key a saved bus stays, and the map is as dark as the app", async ({ page }) => {
  const styles: string[] = [];
  page.on("request", (r) => void (r.url().includes("/styles/") && styles.push(r.url().split("/").pop()!)));
  let asked = 0;
  await page.route("**/api/route", (route) => {
    if (route.request().postDataJSON().mode !== "TRANSIT") return route.fulfill({ json: { route: { durationSec: 300, distanceM: 400 } } });
    asked++;
    return route.fulfill({ status: 404, json: { error: "Needs a Google Maps key.", code: "transitKey" } });
  });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  await page.getByRole("button", { name: /Try ›/ }).click();
  await page.locator(".day-rail, aside, nav").getByText("Valletta old town", { exact: false }).first().click();
  await expect(day(page, 2)).toContainText("TD13");
  await expect.poll(() => asked).toBeGreaterThan(0);
  await page.waitForTimeout(300);
  await expect(day(page, 2)).toContainText("TD13");
  await expect(day(page, 2)).not.toContainText("no route");
  await expect.poll(() => styles).toEqual(["dark"]);
  await page.emulateMedia({ colorScheme: "light" });
  await expect.poll(() => styles).toEqual(["dark", "liberty"]);
});
