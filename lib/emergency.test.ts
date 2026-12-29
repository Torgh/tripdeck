import { describe, expect, it } from "vitest";
import { countryCode, countryOnDay, driverAddress, emergencyCountries, emergencyHtml, emergencyMissing, emergencyParts, insured, numbersOf, SOLO, stayFor, telHref } from "./emergency";
import { mergeTrips } from "./merge";
import { tripShareHtml } from "./shareHtml";
import { tripWith } from "./testUtils";
import { computeTripTimeline } from "./timeline";
import { copyTrip } from "./tripOps";
import type { Item, Trip } from "./types";

const place = (address: string) => ({ lat: 1, lng: 1, address });
const hotel: Item = { id: "h", type: "stay", title: "Baan Talay", stay: { nights: 2 }, location: place("Koh Tao, Tajlandia") };
const flight: Item = { id: "f", type: "transport", title: "Flight", location: place("Doha, Qatar"), transport: { kind: "flight" } };
const thai = (more: Partial<Trip> = {}): Trip => ({ ...tripWith([[flight, hotel], [], []]), destination: "Asia", ...more });
const numbers = { TH: { code: "TH", numbers: [{ kind: "police" as const, phone: "191" }, { kind: "ambulance" as const, phone: "1669" }], sources: [{ title: "x", url: "https://example.org" }], checkedAt: "2026-12-29T10:00:00Z" } };

describe("the trip's countries", () => {
  it("reads them from addresses in any language, without the airports on the way", () => {
    expect(emergencyCountries(thai())).toEqual(["TH"]);
    expect([countryCode("Tailandia"), countryCode("USA"), countryCode("Atlantis")]).toEqual(["TH", "US", undefined]);
    expect(countryOnDay(thai(), 1)).toBe("TH");
  });

  it("falls back to the destination", () => {
    expect(emergencyCountries({ ...tripWith([[]]), destination: "Valletta, Malta" })).toEqual(["MT"]);
  });
});

describe("numbers", () => {
  it("knows 112 in the EU only, and puts the ambulance first", () => {
    expect(numbersOf(thai(), "MT")).toEqual([{ kind: "general", phone: "112" }]);
    expect(numbersOf(thai(), "TH")).toEqual([]);
    expect(numbersOf(thai({ emergency: { countries: numbers } }), "TH").map((n) => n.phone)).toEqual(["1669", "191"]);
  });

  it("dials phone numbers and nothing else", () => {
    expect(telHref("+39 06 4211-5685")).toBe("tel:+390642115685");
    expect(telHref("191 / 1155")).toBe("tel:191");
    expect(telHref("*112#")).toBe("tel:*112%23");
    expect([telHref("javascript:alert(1)"), telHref("ask at reception"), telHref("")]).toEqual([undefined, undefined, undefined]);
  });
});

describe("what is missing", () => {
  it("counts the parts, with diving only on a trip with dives", () => {
    expect(emergencyParts(thai()).map((p) => p.kind)).toEqual(["numbers", "embassy", "stays", "insurance"]);
    const dive: Item = { id: "d", type: "dive", title: "Reef", dive: { dives: 1, gas: "air" } };
    expect(emergencyParts({ ...tripWith([[hotel, dive]]), destination: "x" }).map((p) => p.kind).slice(-2)).toEqual(["hotline", "chamber"]);
    // At home there is no embassy.
    expect(emergencyParts(thai({ passports: ["TH"] })).map((p) => p.kind)).not.toContain("embassy");
  });

  it("is nothing once all is filled in; a Latin address will not do for a Thai driver", () => {
    const full = { ...hotel, stay: { nights: 2, phone: "+66 1", localAddress: "เกาะเต่า" } };
    const emergency = { countries: { TH: { ...numbers.TH, embassies: [{ name: "Embassy", phone: "+66 2" }] } }, insurance: { [SOLO]: { policy: "P1" } } };
    expect(emergencyMissing({ ...thai({ emergency }), items: { f: flight, h: full } })).toBe(0);
    expect(emergencyMissing({ ...thai({ emergency }), items: { f: flight, h: { ...full, stay: { nights: 2, phone: "+66 1" } } } })).toBe(1);
  });

  it("asks for every traveller's policy", () => {
    const trip = thai({ travellers: { a: { id: "a", name: "Ala" }, t: { id: "t", name: "Tomek" } }, emergency: { insurance: { a: { policy: "P1" } } } });
    expect(insured(trip).map((p) => [p.name, p.insurance?.policy])).toEqual([["Ala", "P1"], ["Tomek", undefined]]);
  });
});

describe("the stay to be taken to", () => {
  it("is tonight's, or the next one before the trip", () => {
    expect(stayFor(thai(), 1)).toMatchObject({ tonight: true, stay: { id: "h" } });
    expect(stayFor(thai(), undefined)).toMatchObject({ tonight: false, stay: { id: "h" } });
    expect(stayFor(thai(), 2)).toBeUndefined();
    expect(driverAddress(hotel)).toEqual({ name: "Baan Talay", address: "Koh Tao, Tajlandia" });
  });
});

describe("where it goes", () => {
  const trip = thai({ emergency: { countries: numbers, insurance: { [SOLO]: { policy: "SECRET-1", phone: "+48 1 <b>" } } } });

  it("prints escaped, and leaves policies out of a shared page and a copied trip", () => {
    const html = emergencyHtml(trip, "en");
    expect(html).toContain("SECRET-1");
    expect(html).not.toContain("<b>");
    expect(tripShareHtml(trip, computeTripTimeline(trip), { lang: "en" } as never)).not.toContain("SECRET-1");
    const copy = copyTrip(trip, "Copy");
    expect(JSON.stringify(copy)).not.toContain("SECRET-1");
    expect(copy.emergency?.countries?.TH.numbers).toHaveLength(2);
  });

  it("merges parts filled in on two devices", () => {
    const base = thai();
    const mine = { ...base, emergency: { countries: numbers } };
    const theirs = { ...base, emergency: { insurance: { [SOLO]: { policy: "P2" } } } };
    expect(mergeTrips(base, mine, theirs)).toMatchObject({ emergency: { countries: { TH: { code: "TH" } }, insurance: { [SOLO]: { policy: "P2" } } } });
  });
});
