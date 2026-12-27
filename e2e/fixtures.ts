import { expect, test as base, type Page } from "@playwright/test";

/** The app's own endpoints that ask services on the internet. */
const LOOKUPS = /\/api\/(ai|climate|elevation|forecast|places|rates|route|timezone)(\/|\?|$)/;

/**
 * Pages without the internet: map tiles, place search, routes and rates all fail, as they do offline.
 * So the tests depend on nobody's server, and an uncaught error in the app fails them.
 */
export const test = base.extend<{ noInternet: void }>({
  noInternet: [
    async ({ context, page }, use) => {
      await context.route(
        (url) => !["127.0.0.1", "localhost"].includes(url.hostname) || LOOKUPS.test(url.pathname),
        (route) => route.abort("internetdisconnected"),
      );
      const errors: string[] = [];
      page.on("pageerror", (err) => errors.push(err.message));
      await use();
      expect(errors, "uncaught errors in the page").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

/** Fills in the new trip dialog, the same on the desktop and the phone. */
export async function createTrip(page: Page, trip: { destination: string; name: string; days: number }) {
  await page.getByRole("button", { name: "Your first trip goes here" }).click();
  const dialog = page.getByRole("dialog", { name: "New trip" });
  await dialog.getByLabel("Destination").fill(trip.destination);
  await dialog.getByLabel("Trip name").fill(trip.name);
  await dialog.getByLabel("Number of days").fill(String(trip.days));
  await dialog.getByRole("button", { name: "Create trip" }).click();
  await expect(dialog).toBeHidden();
}
