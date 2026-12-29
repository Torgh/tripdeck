import { readFile } from "node:fs/promises";
import { createTrip, expect, test } from "./fixtures";

test("a trip made on the phone is still there after a restart", async ({ page }) => {
  await page.goto("/");
  await createTrip(page, { destination: "Lisbon", name: "Lisbon weekend", days: 3 });
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("menuitem", { name: "A place or a booking" }).click();
  const dialog = page.getByRole("dialog", { name: "Add to trip" });
  await dialog.getByLabel("Title").fill("Belém Tower");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator(".card-title", { hasText: "Belém Tower" })).toBeVisible();

  // The app writes its trips a moment after the last change.
  await expect.poll(() => page.evaluate(() => JSON.stringify(localStorage))).toContain("Belém Tower");
  await page.reload();
  await page.getByRole("button", { name: /Lisbon weekend/ }).click();
  await expect(page.locator(".card-title", { hasText: "Belém Tower" })).toBeVisible();
});

test("the demo trip opens without internet and fits the screen", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Try ›/ }).click();
  await expect(page.locator(".day-strip")).toBeVisible();
  await expect(page.locator(".day-head")).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test("medicines typed into the emergency card stay out of the trip", async ({ page }) => {
  await page.goto("/");
  await createTrip(page, { destination: "Lisbon, Portugal", name: "Lisbon weekend", days: 2 });
  const open = async () => {
    await page.locator("header button").last().click();
    await page.getByRole("menuitem", { name: "Emergency card" }).click();
  };
  await open();
  const card = page.getByRole("dialog", { name: "Emergency card" });
  await expect(card.getByRole("link", { name: /112/ })).toHaveAttribute("href", "tel:112");
  await card.getByRole("button", { name: "Edit: Relatives and health" }).click();
  await card.getByLabel("Medicines and allergies").fill("allergic to penicillin");
  await card.getByRole("button", { name: "Save", exact: true }).click();
  // The field's own text counts as the card's: it closes only once the note is on the phone.
  await expect(card.getByLabel("Medicines and allergies")).toBeHidden();
  await expect(card).toContainText("allergic to penicillin");

  // Still there after a restart, and in none of the places that sync or export.
  await page.reload();
  await page.getByRole("button", { name: /Lisbon weekend/ }).click();
  await open();
  await expect(card).toContainText("allergic to penicillin");
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain("penicillin");
});

test("the dives go to DiveDeck's phone app and come back as they went", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Try ›/ }).click();
  const download = page.waitForEvent("download");
  await page.locator("header button").last().click();
  await page.getByRole("menuitem", { name: /Send the dives to DiveDeck/ }).click();
  const sent = JSON.parse(await readFile(await (await download).path(), "utf8"));
  expect(sent).toMatchObject({ format: "tripdeck/dive-plan", version: 1 });

  const { itemId, date } = sent.plan.dives[0];
  const logged = [{ id: "x", start: `${date}T09:12:00`, maxDepthM: 17.6, durationMin: 41 }];
  const back = { format: "divedeck/trip", version: 1, id: sent.id, name: sent.plan.name, trip: { own: false, dives: [{ itemId, date, logged }] } };
  await page.goto("/");
  await page.locator('input[type="file"]').first().setInputFiles({ name: "back.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(back)) });
  await expect(page.getByRole("status").filter({ hasText: "has what DiveDeck knows" })).toBeVisible();
  await expect.poll(() => page.evaluate(() => JSON.stringify(localStorage))).toContain("17.6");
});
