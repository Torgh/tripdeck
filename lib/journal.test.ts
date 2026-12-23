import { describe, expect, it } from "vitest";
import { askAboutDay, journalDays, journalHtml, withJournalNote } from "./journal";
import { mergeTrips } from "./merge";
import { tripWith } from "./testUtils";
import { copyTrip } from "./tripOps";

const trip = tripWith([
  [{ id: "a", type: "place", title: "Mdina <old town>" }, { id: "h", type: "stay", title: "Hotel", stay: { nights: 2 }, booking: { reference: "SECRET-1", price: "€90" } }],
  [{ id: "b", type: "food", title: "Lunch" }],
]);
const [one, two] = trip.days.map((d) => d.id);

describe("the trip's journal", () => {
  it("becomes a page with the days written about, and no bookings", () => {
    const html = journalHtml({ ...trip, journal: withJournalNote(trip, one, "Hot & lovely") }, new Map([[one, ["data:image/jpeg;base64,AA"]]]), "en");
    expect(html).toContain("Hot &amp; lovely");
    expect(html).toContain("Mdina &lt;old town&gt;");
    expect(html).toContain('<img src="data:image/jpeg;base64,AA"');
    expect(html).not.toMatch(/SECRET|Hotel|€90|Lunch/);
  });

  it("drops an emptied note, and stays with its own trip", () => {
    const written = { ...trip, journal: withJournalNote(trip, one, "x") };
    expect(withJournalNote(written, one, "  ")).toEqual({});
    expect(copyTrip(written, "Again")).not.toHaveProperty("journal");
  });

  it("keeps notes written on both devices", () => {
    const merged = mergeTrips(trip, { ...trip, journal: withJournalNote(trip, one, "phone") }, { ...trip, journal: withJournalNote(trip, two, "pc") });
    expect(merged.journal).toEqual({ [one]: { note: "phone" }, [two]: { note: "pc" } });
  });

  it("knows which day is still to be written about", () => {
    const none = () => false;
    expect(journalDays(trip, none)).toEqual({ written: 0, next: 0 });
    expect(journalDays({ ...trip, journal: withJournalNote(trip, one, "x") }, none)).toEqual({ written: 1, next: 1 });
    expect(journalDays({ ...trip, journal: withJournalNote(trip, one, "x") }, (id) => id === two)).toEqual({ written: 2, next: 1 });
  });

  it("asks about today in the evening, once", () => {
    const at = (hour: number) => new Date(2027, 0, 12, hour);
    expect(askAboutDay(trip, one, at(17), false)).toBe(false);
    expect(askAboutDay(trip, one, at(18), false)).toBe(true);
    expect(askAboutDay(trip, one, at(21), true)).toBe(false);
    expect(askAboutDay({ ...trip, journal: withJournalNote(trip, one, "x") }, one, at(21), false)).toBe(false);
  });
});
