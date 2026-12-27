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
