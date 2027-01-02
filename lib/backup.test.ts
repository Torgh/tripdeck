import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { backupName, isZip, makeBackup, planRestore, readBackup, voucherBytes, withBackup, type VoucherContent } from "./backup";
import { importOnPc } from "./roundTrip";
import { tripWith } from "./testUtils";
import type { Item, Trip } from "./types";

const card = (id: string, title = id): Item => ({ id, type: "place", title }) as Item;
const at = (trip: Trip, updatedAt: string): Trip => ({ ...trip, updatedAt });
const trip = at({ ...tripWith([[card("a"), card("b")], [card("c")]]), name: "Malta & Gozo" }, "2027-01-01T10:00:00.000Z");
const without = (t: Trip, id: string, updatedAt: string): Trip => {
  const { [id]: _gone, ...items } = t.items;
  return at({ ...t, items, days: t.days.map((d) => ({ ...d, itemIds: d.itemIds.filter((i) => i !== id) })) }, updatedAt);
};
const voucher = (patch: Partial<VoucherContent> = {}): VoucherContent => ({
  id: "v1",
  tripId: trip.id,
  itemId: "a",
  name: "ticket.png",
  addedAt: "2027-01-01T09:00:00.000Z",
  pages: [new Blob(["png"], { type: "image/png" })],
  ...patch,
});
const pdf = voucher({
  id: "v2",
  name: "hotel.pdf",
  original: new Blob(["the pdf"], { type: "application/pdf" }),
  pages: [new Blob(["page 1"]), new Blob(["page 2"])],
});

describe("a backup", () => {
  it("brings back the trips and vouchers as they were", async () => {
    const base = at(trip, "2026-12-01T00:00:00.000Z");
    const file = await makeBackup([{ trip, copies: { base } }], [voucher(), pdf]);
    expect(await isZip(file)).toBe(true);
    const backup = await readBackup(file);
    expect(backup.trips).toEqual([{ trip, copies: { base, sent: undefined } }]);
    const [picture, document] = backup.vouchers;
    expect(await backup.read(picture.pages![0])!.text()).toBe("png");
    // Only the PDF: its pages are made from it again.
    expect(document.pages).toBeUndefined();
    const original = backup.read(document.original!)!;
    expect([original.type, await original.text()]).toEqual(["application/pdf", "the pdf"]);
    expect(voucherBytes([voucher(), pdf])).toBe("png".length + "the pdf".length);
  });

  it("holds trip files the PC can import one by one", async () => {
    const { unzipSync, strFromU8 } = await import("fflate");
    const files = unzipSync(new Uint8Array(await (await makeBackup([{ trip, copies: {} }], [])).arrayBuffer()));
    const path = Object.keys(files).find((f) => f.startsWith("trips/"))!;
    expect(path).toBe("trips/1-malta-gozo.tripdeck.json");
    expect(importOnPc(JSON.parse(strFromU8(files[path])), {})).toMatchObject({ id: trip.id, name: "Malta & Gozo" });
  });

  it("is refused when it is something else, or from a newer TripDeck", async () => {
    expect(await isZip(new Blob(['{"a":1}']))).toBe(false);
    await expect(readBackup(new Blob(["PK\u0003\u0004 cut off"]))).rejects.toMatchObject({ code: "notABackup" });
    const zip = (files: Record<string, unknown>) =>
      new Blob([zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(JSON.stringify(v))]))) as Uint8Array<ArrayBuffer>]);
    await expect(readBackup(zip({ "photo.json": {} }))).rejects.toMatchObject({ code: "notABackup" });
    const index = { format: "tripdeck/backup", version: 1, createdAt: "", trips: [], vouchers: [] };
    await expect(readBackup(zip({ "backup.json": { ...index, version: 2 } }))).rejects.toMatchObject({ code: "newerBackup" });
    await expect(readBackup(zip({ "backup.json": { ...index, trips: ["gone.json"] } }))).rejects.toMatchObject({ code: "notABackup" });
    // An id that is not one could name another file or card.
    await expect(
      readBackup(zip({ "backup.json": { ...index, trips: ["t"] }, t: { ...trip, id: "../x" } })),
    ).rejects.toThrow();
  });

  it("names the file by its day", () => {
    expect(backupName(new Date("2026-12-28T10:00:00Z"))).toBe("tripdeck-backup-2026-12-28.zip");
  });
});

describe("withBackup", () => {
  it("keeps newer changes and brings back what is missing", () => {
    const edited = without(trip, "b", "2027-01-05T00:00:00.000Z");
    const here = { ...edited, name: "Malta", items: { ...edited.items, a: card("a", "New title") } };
    const restored = withBackup(here, trip);
    expect(restored.name).toBe("Malta");
    expect(restored.items.a.title).toBe("New title");
    expect(restored.days[0].itemIds).toEqual(["a", "b"]);
  });

  it("takes the backup's version when that is the newer one", () => {
    const old = at({ ...trip, name: "Old name", items: { ...trip.items, x: card("x") }, ideas: ["x"] }, "2026-01-01T00:00:00.000Z");
    const restored = withBackup(old, trip);
    expect(restored.name).toBe("Malta & Gozo");
    expect(restored.ideas).toEqual(["x"]);
  });

  it("does not bring back a day taken out since: its cards go to Ideas", () => {
    const { c: _c, ...items } = trip.items;
    const shorter = at({ ...trip, items, days: trip.days.slice(0, 1) }, "2027-01-05T00:00:00.000Z");
    const restored = withBackup(shorter, trip);
    expect(restored.days).toHaveLength(1);
    expect(restored.ideas).toEqual(["c"]);
  });

  it("leaves a trip alone when the backup adds nothing", () => {
    const more = at({ ...trip, items: { ...trip.items, d: card("d") }, ideas: ["d"] }, "2027-01-05T00:00:00.000Z");
    expect(withBackup(more, trip)).toBe(more);
    expect(withBackup(trip, trip)).toBe(trip);
  });
});

describe("planRestore", () => {
  it("says what will happen to each trip", async () => {
    const backup = await readBackup(await makeBackup([{ trip, copies: {} }], [voucher()]));
    const kinds = (here: Record<string, Trip>, ids: string[] = []) =>
      planRestore(backup, here, new Set(ids)).map((s) => [s.kind, s.vouchers.length, s.newerHere]);
    expect(kinds({})).toEqual([["new", 1, false]]);
    expect(kinds({ [trip.id]: trip }, ["v1"])).toEqual([["same", 0, false]]);
    // Only a voucher is missing.
    expect(kinds({ [trip.id]: trip })).toEqual([["merge", 1, false]]);
    expect(kinds({ [trip.id]: without(trip, "b", "2027-01-05T00:00:00.000Z") }, ["v1"])).toEqual([["merge", 0, true]]);
  });
});
