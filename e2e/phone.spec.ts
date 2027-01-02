import { readFile } from "node:fs/promises";
import { unzipSync } from "fflate";
import { demoTrip } from "../lib/demo";
import { createTrip, expect, test } from "./fixtures";

/** One grey pixel. */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNoAAAAggCBd81ytgAAAABJRU5ErkJggg==", "base64");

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
  await page.getByRole("menuitem", { name: /Send and copy/ }).click();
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

test("routes come by themselves once the service is back, whatever else is down", async ({ page }) => {
  // Heights and time zones stay out of reach (fixtures.ts); only the routes recover.
  let up = false;
  let refused = 0;
  await page.route("https://routing.openstreetmap.de/**", (route) => {
    if (!up) {
      refused++;
      return route.abort("internetdisconnected");
    }
    return route.fulfill({
      headers: { "Access-Control-Allow-Origin": "*" },
      json: { code: "Ok", routes: [{ duration: 600, distance: 5000, geometry: "_p~iF~ps|U_ulLnnqC" }] },
    });
  });
  await page.clock.install();
  await page.goto("/");
  // One leg only, from a flight to the rental car: more would queue up and hide that nobody asks again.
  const demo = demoTrip();
  const [flight, rental] = demo.days[0].itemIds.map((id) => demo.items[id]);
  delete flight.location!.timeZone;
  delete flight.transport!.toLocation!.timeZone;
  const trip = {
    ...demo,
    name: "No routes yet",
    days: [{ ...demo.days[0], itemIds: [flight.id, rental.id] }],
    ideas: [],
    items: { [flight.id]: flight, [rental.id]: rental },
    legs: {},
  };
  await page.locator('input[type="file"]').first().setInputFiles({ name: "trip.tripdeck.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(trip)) });
  await expect(page.locator(".day-strip")).toBeVisible();
  await expect.poll(() => refused).toBeGreaterThan(0);
  await page.clock.runFor(2_000);
  up = true;
  await page.clock.runFor(60_000);
  await expect.poll(() => page.evaluate(() => JSON.stringify(localStorage))).toContain("_p~iF~ps|U_ulLnnqC");
});

test("files picked for a new card are rows, with the bin at the right", async ({ page }) => {
  await page.goto("/");
  await createTrip(page, { destination: "Lisbon", name: "Lisbon weekend", days: 3 });
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("menuitem", { name: "A place or a booking" }).click();
  const dialog = page.getByRole("dialog", { name: "Add to trip" });
  const long = "Booking_confirmation_with_a_very_long_name_2027-01-02.png";
  await dialog.locator('input[type="file"]').setInputFiles([
    { name: "ticket.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4") },
    { name: long, mimeType: "image/png", buffer: Buffer.from("x") },
  ]);
  const rows = dialog.locator(".voucher-list li");
  await expect(rows).toHaveCount(2);
  await expect(dialog.locator(".voucher-list")).toHaveCSS("list-style-type", "none");
  const row = (await rows.nth(1).boundingBox())!;
  const bin = (await dialog.getByRole("button", { name: `Remove ${long}` }).boundingBox())!;
  expect(bin.width).toBeGreaterThanOrEqual(44);
  expect(row.x + row.width - (bin.x + bin.width)).toBeLessThan(8);
  await dialog.getByRole("button", { name: "Remove ticket.pdf" }).click();
  await expect(rows).toHaveCount(1);
});

test("trips that can't be read are kept, not written over", async ({ page }) => {
  // There before the app first reads it.
  await page.addInitScript(() => {
    if (!localStorage.length) localStorage.setItem("CapacitorStorage.trips", '{"abc":{"name":"Cut o');
  });
  await page.goto("/");
  const dialog = page.getByRole("dialog", { name: "Some trips could not be read" });
  const download = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Save the file" }).click();
  expect(await readFile(await (await download).path(), "utf8")).toBe('{"abc":{"name":"Cut o');
  await dialog.getByRole("button", { name: "Close" }).click();

  await createTrip(page, { destination: "Lisbon", name: "Lisbon weekend", days: 2 });
  await expect.poll(() => page.evaluate(() => localStorage.getItem("CapacitorStorage.trips"))).toContain("Lisbon weekend");
  expect(await page.evaluate(() => JSON.stringify(localStorage))).toContain("Cut o");
  // Said once.
  await page.reload();
  await expect(page.getByRole("button", { name: /Lisbon weekend/ })).toBeVisible();
  await expect(dialog).toBeHidden();
});

test("a backup brings the trips and their files to an empty phone, and deletes nothing", async ({ page }) => {
  await page.goto("/");
  await createTrip(page, { destination: "Lisbon, Portugal", name: "Lisbon weekend", days: 2 });
  const addCard = async (title: string, file?: string) => {
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await page.getByRole("menuitem", { name: "A place or a booking" }).click();
    const editor = page.getByRole("dialog", { name: "Add to trip" });
    await editor.getByLabel("Title").fill(title);
    if (file) await editor.locator('input[type="file"]').setInputFiles({ name: file, mimeType: "image/png", buffer: PNG });
    await editor.getByRole("button", { name: "Save", exact: true }).click();
    await expect(editor).toBeHidden();
  };
  await addCard("Belém Tower", "tower.png");
  // What is only for this phone must not be in the file.
  await page.locator("header button").last().click();
  await page.getByRole("menuitem", { name: "Emergency card" }).click();
  const card = page.getByRole("dialog", { name: "Emergency card" });
  await card.getByRole("button", { name: "Edit: Relatives and health" }).click();
  await card.getByLabel("Medicines and allergies").fill("allergic to penicillin");
  await card.getByRole("button", { name: "Save", exact: true }).click();
  await expect(card.getByLabel("Medicines and allergies")).toBeHidden();
  await page.goto("/");

  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("button", { name: /Make a backup/ }).click();
  const download = page.waitForEvent("download");
  const dialog = page.getByRole("dialog", { name: "Backup" });
  await expect(dialog).toContainText("1 file,");
  await dialog.getByRole("button", { name: "Create the backup" }).click();
  const made = await (await download).path();
  await expect(page.getByRole("button", { name: /Make a backup/ })).toContainText("1 trip");
  const files = unzipSync(new Uint8Array(await readFile(made)));
  expect(Object.keys(files).sort()).toEqual(["backup.json", "trips/1-lisbon-weekend.tripdeck.json", "vouchers/1-1.png"]);
  for (const bytes of Object.values(files)) expect(Buffer.from(bytes).toString()).not.toContain("penicillin");

  // A new phone.
  await page.evaluate(async () => {
    localStorage.clear();
    for (const { name } of await indexedDB.databases()) indexedDB.deleteDatabase(name!);
  });
  await page.goto("/");
  await expect(page.getByRole("button", { name: /Plan your first trip/ })).toBeVisible();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /A trip from someone else/ }).click();
  const choose = { name: "backup.zip", mimeType: "application/zip", buffer: await readFile(made) };
  await (await chooser).setFiles(choose);
  const restore = page.getByRole("dialog", { name: "Restore from a backup" });
  await expect(restore.getByText("New", { exact: true })).toBeVisible();
  await restore.getByRole("button", { name: "Restore 1 trip" }).click();
  await expect(restore).toBeHidden();
  await page.getByRole("button", { name: /Lisbon weekend/ }).click();
  await expect(page.locator(".card-title", { hasText: "Belém Tower" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Belém Tower \(1\)/ })).toBeVisible();

  // Once more over a trip with a newer card: the phone has it all, and keeps the card.
  await addCard("Time Out Market");
  await page.goto("/");
  await page.locator('input[type="file"]').first().setInputFiles(choose);
  await expect(restore.getByRole("button", { name: "Nothing to restore" })).toBeDisabled();
  await restore.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: /Lisbon weekend/ }).click();
  await expect(page.locator(".card-title", { hasText: "Time Out Market" })).toBeVisible();
});

test("the language is chosen in the settings", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("radio", { name: "Polski" }).click();
  await expect(page.getByRole("heading", { name: "Ustawienia" })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await page.reload();
  await expect(page.getByRole("button", { name: /Zaplanuj pierwszą podróż/ })).toBeVisible();
});

test("the trip's menu fits the screen, and sending has a sheet of its own", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /\(demo\)/ }).click();
  await expect(page.locator(".appbar-title")).toContainText(/€.* of €/);
  await page.locator(".appbar-tab").last().click();
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem", { name: "The trip in numbers" })).toBeVisible();
  expect(await menu.evaluate((e) => e.scrollHeight - e.clientHeight)).toBeLessThanOrEqual(0);
  await menu.getByRole("menuitem", { name: /Send and copy/ }).click();
  await expect(page.getByRole("menu", { name: "Send and copy" }).getByRole("menuitem")).toHaveCount(5);
  // Android's back closes the sheet, not the trip.
  await page.evaluate(() => window.dispatchEvent(new Event("app-back", { cancelable: true })));
  await expect(menu).toBeHidden();
  await expect(page.locator(".appbar-title")).toBeVisible();
});
