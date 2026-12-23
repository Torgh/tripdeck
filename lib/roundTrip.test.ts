import { describe, expect, it } from "vitest";
import { copiesAfterImport, importOnPc, importOnPhone, phoneFile, tripFromPc, type PhoneCopies } from "./roundTrip";
import * as ops from "./tripOps";
import type { Item, Trip } from "./types";

const card = (id: string, extra: Partial<Item> = {}): Item => ({ id, type: "place", title: id, ...extra });

let clock = 0;
/** An edit, saved later than everything before it. */
const edit = (trip: Trip, fn: (t: Trip) => Trip): Trip => ({
  ...fn(structuredClone(trip)),
  updatedAt: new Date(Date.UTC(2026, 11, 1, 0, 0, ++clock)).toISOString(),
});
const add = (id: string) => (t: Trip) => ops.addItem(t, card(id), t.days[0].id);
const rename = (id: string, title: string) => (t: Trip) => ({ ...t, items: { ...t.items, [id]: { ...t.items[id], title } } });
const titles = (t: Trip) => t.days[0].itemIds.map((id) => t.items[id].title).sort();
/** What a file holds after it was written and read. */
const file = (x: unknown): unknown => JSON.parse(JSON.stringify(x));

function start() {
  const trip = edit(ops.createTrip({ name: "Malta", destination: "Malta", startDate: "2027-05-01", days: 2 }), add("a"));
  const phone = importOnPhone(file(trip), undefined, {});
  return { pc: trip, phone, copies: { base: phone } as PhoneCopies };
}

describe("a trip edited on the phone and on the PC", () => {
  it("replaces the phone's copy when nothing was changed there", () => {
    const { pc, phone, copies } = start();
    const newer = edit(pc, (t) => ops.removeItem(add("b")(t), "a"));
    expect(importOnPhone(file(newer), phone, copies)).toEqual(newer);
  });

  it("keeps the phone's changes when a newer export is imported", () => {
    const { pc, phone, copies } = start();
    const merged = importOnPhone(file(edit(pc, add("pc"))), edit(phone, add("phone")), copies);
    expect(titles(merged)).toEqual(["a", "pc", "phone"]);
  });

  it("merges the phone's file into the PC's trip, also what the phone deleted", () => {
    const { pc, phone, copies } = start();
    const onPhone = edit(phone, (t) => ops.removeItem(add("phone")(t), "a"));
    const onPc = edit(pc, add("pc"));
    const merged = importOnPc(file(phoneFile(onPhone, copies)), { [pc.id]: onPc });
    expect(merged.id).toBe(pc.id);
    expect(titles(merged)).toEqual(["pc", "phone"]);
    expect(merged.mergedFrom).toBe(onPhone.updatedAt);
    expect(merged).not.toHaveProperty("phone");
  });

  it("goes there and back: edits of a card the phone added are not lost on either side", () => {
    const { pc, phone, copies } = start();
    const sent = edit(phone, add("new"));
    const onPc = edit(importOnPc(file(phoneFile(sent, copies)), { [pc.id]: pc }), rename("new", "PC's name"));
    // The PC's edit of the card added on the phone, which the phone has not touched since.
    const back = importOnPhone(file(onPc), sent, { ...copies, sent });
    expect(titles(back)).toEqual(["PC's name", "a"]);
    // The phone deleted it meanwhile: with what was sent as the common version, that is a deletion.
    const plain = importOnPc(file(phoneFile(sent, copies)), { [pc.id]: pc });
    expect(titles(importOnPhone(file(plain), edit(sent, (t) => ops.removeItem(t, "new")), { ...copies, sent }))).toEqual(["a"]);
  });

  it("keeps a card deleted that the PC added after merging the phone's file", () => {
    const { pc, phone, copies } = start();
    const sent = edit(phone, add("phone"));
    const onPc = edit(importOnPc(file(phoneFile(sent, copies)), { [pc.id]: pc }), add("pc"));
    const back = importOnPhone(file(onPc), sent, { ...copies, sent });
    const after = copiesAfterImport(tripFromPc(file(onPc)), { ...copies, sent });
    const deleted = edit(back, (t) => ops.removeItem(t, "pc"));
    // Whichever way the next file goes.
    expect(titles(importOnPhone(file(edit(onPc, add("later"))), deleted, after))).toEqual(["a", "later", "phone"]);
    expect(titles(importOnPc(file(phoneFile(deleted, after)), { [pc.id]: onPc }))).toEqual(["a", "phone"]);
    // The PC has not merged the last file yet: it stays the version to compare with.
    expect(copiesAfterImport(pc, { ...copies, sent }).sent).toBe(sent);
  });

  it("does not take cards for deleted when the PC never got the last file", () => {
    const { pc, phone, copies } = start();
    const sent = edit(phone, add("new"));
    const merged = importOnPhone(file(edit(pc, add("pc"))), sent, { ...copies, sent });
    expect(titles(merged)).toEqual(["a", "new", "pc"]);
  });

  it("brings a trip made on the phone, and later its changes", () => {
    const made = edit(ops.createTrip({ name: "Pai", destination: "Thailand", days: 1 }), add("one"));
    const pc = importOnPc(file(phoneFile(made, {})), {});
    expect(pc.id).toBe(made.id);
    const second = edit(made, add("two"));
    // Sent twice, the first one imported: known by its date.
    expect(titles(importOnPc(file(phoneFile(second, { sent: made })), { [pc.id]: pc }))).toEqual(["one", "two"]);
    // Or not known: nothing either side has is dropped.
    const onPc = edit(pc, add("pc"));
    expect(titles(importOnPc(file(phoneFile(second, { sent: second })), { [pc.id]: onPc }))).toEqual(["one", "pc", "two"]);
  });

  it("adds any other file as a new trip on the PC", () => {
    const { pc } = start();
    expect(importOnPc(file(pc), { [pc.id]: pc }).id).not.toBe(pc.id);
    expect(() => importOnPc({ phone: {} }, {})).toThrow();
  });

  it("ignores another phone's copies in a file", () => {
    const { phone, copies } = start();
    expect(tripFromPc(file(phoneFile(phone, copies)))).toEqual(phone);
  });
});
