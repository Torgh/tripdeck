import { afterEach, describe, expect, it, vi } from "vitest";
import { DriveStore } from "./driveStore";
import { fakeGoogleDrive } from "./server/testUtils";
import * as ops from "./tripOps";
import type { Item, Trip } from "./types";

const card = (id: string): Item => ({ id, type: "place", title: id });
let clock = 0;
const edit = (trip: Trip, fn: (t: Trip) => Trip): Trip => ({
  ...fn(structuredClone(trip)),
  updatedAt: new Date(Date.UTC(2026, 11, 1, 0, 0, ++clock)).toISOString(),
});
const add = (id: string) => (t: Trip) => ops.addItem(t, card(id), t.days[0].id);
const cards = (t?: Trip) => Object.keys(t!.items).sort();

/** One Drive, and a store for each device that uses it. */
function setup() {
  const drive = fakeGoogleDrive();
  const device = (request: (url: string, init?: RequestInit) => Promise<Response> = drive.fetch) => new DriveStore(request, () => "me@example.com");
  const trip = edit(ops.createTrip({ name: "Malta", destination: "Malta", startDate: "2027-05-01", days: 2 }), add("a"));
  return { drive, device, trip };
}

afterEach(() => void vi.restoreAllMocks());

describe("DriveStore", () => {
  it("merges what another device saved between reading and saving", async () => {
    const { device, trip } = setup();
    const [phone, pc] = [device(), device()];
    await phone.put(trip);
    const [onPhone, onPc] = [(await phone.get(trip.id))!, (await pc.get(trip.id))!];
    // Both saw the same version, so neither knows about the other.
    await pc.put(edit(onPc, add("pc")));
    const mine = edit(onPhone, add("phone"));
    await phone.put(mine);
    const now = await pc.get(trip.id);
    expect(cards(now)).toEqual(["a", "pc", "phone"]);
    // A version neither has: both fetch it on their next sync.
    expect(now!.updatedAt).not.toBe(mine.updatedAt);
  });

  it("keeps a deletion made at the same time", async () => {
    const { device, trip } = setup();
    const [phone, pc] = [device(), device()];
    await phone.put(trip);
    const [onPhone, onPc] = [(await phone.get(trip.id))!, (await pc.get(trip.id))!];
    await pc.put(edit(onPc, (t) => ops.removeItem(t, "a")));
    await phone.put(edit(onPhone, add("phone")));
    expect(cards(await pc.get(trip.id))).toEqual(["phone"]);
  });

  it("saves once when nobody else did", async () => {
    const { drive, device, trip } = setup();
    const phone = device();
    await phone.put(trip);
    await phone.put(edit((await phone.get(trip.id))!, add("b")));
    await phone.put(edit((await phone.get(trip.id))!, add("c")));
    expect([...drive.files.values()].find((f) => !f.folder)!.revisions).toHaveLength(3);
  });

  it("still saves when the earlier versions can't be checked", async () => {
    const { drive, device, trip } = setup();
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const phone = device(async (url, init) => {
      if (url.includes("/revisions")) throw new Error("offline");
      return drive.fetch(url, init);
    });
    await phone.put(trip);
    await phone.put(edit((await phone.get(trip.id))!, add("b")));
    expect(cards(await phone.get(trip.id))).toEqual(["a", "b"]);
  });
});
