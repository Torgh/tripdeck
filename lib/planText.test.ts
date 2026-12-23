import { describe, expect, it } from "vitest";
import { demoTrip } from "./demo";
import { tripPlanText, type PlanTextOptions } from "./planText";
import { computeTripTimeline } from "./timeline";
import * as ops from "./tripOps";

const NONE = { notes: false, prices: false, references: false };
const text = (options: Partial<PlanTextOptions> = {}, trip = demoTrip()) => tripPlanText(trip, computeTripTimeline(trip), { ...NONE, ...options });

describe("tripPlanText", () => {
  it("puts the question first, then the days with times and travel, and the ideas", () => {
    const trip = demoTrip();
    const out = text({ question: "  Is day 2 too full? " }, trip);
    expect(out.startsWith("Is day 2 too full?\n")).toBe(true);
    expect(out).toContain(`# ${trip.name}`);
    expect(out.match(/^## Day \d/gm)).toHaveLength(trip.days.length);
    expect(out).toMatch(/^- ~?\d\d:\d\d–\d\d:\d\d .*St John's Co-Cathedral$/m);
    expect(out).toContain("↓ ");
    expect(out).toContain("⚠️");
    for (const id of trip.ideas) expect(out).toContain(trip.items[id].title);
  });

  it("asks something sensible when no question was typed, in the app's language", () => {
    expect(text({ question: " " })).toMatch(/^Look at my trip plan/);
    expect(text({ lang: "pl" })).toMatch(/^Spójrz na plan/);
  });

  it("leaves out booking numbers, prices and notes unless they are chosen", () => {
    const trip = demoTrip();
    const item = Object.values(trip.items).find((i) => trip.days.some((d) => d.itemIds.includes(i.id)))!;
    item.booking = { provider: "Provider X", reference: "REF-123", price: "€77", paid: true, onSite: "€5", cash: true };
    item.notes = "Secret note\nsecond line";
    const plain = text({}, trip);
    for (const s of ["Provider X", "REF-123", "€77", "€5", "Secret note"]) expect(plain).not.toContain(s);
    const all = text({ notes: true, prices: true, references: true }, trip);
    for (const s of ["Provider X", "#REF-123", "€77 ✓", "€5", "   Secret note\n   second line"]) expect(all).toContain(s);
    // The cards' ids mean nothing outside TripDeck.
    expect(all).not.toContain(trip.id);
  });

  it("can send a single day, without the ideas", () => {
    const trip = demoTrip();
    const out = text({ day: 1 }, trip);
    expect(out.match(/^## /gm)).toHaveLength(1);
    expect(out).toContain("## Day 2");
  });

  it("copes with an empty early plan", () => {
    const trip = ops.createTrip({ name: "Pai", destination: "", days: 1 });
    const out = text({}, trip);
    expect(out).toContain("## Day 1");
    expect(out).not.toContain("💡");
  });
});
