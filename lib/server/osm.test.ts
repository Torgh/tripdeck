import { afterEach, describe, expect, it, vi } from "vitest";
import { osmArea, osmNearby, osmSearch, osmSuggest } from "./osm";

const feature = (name: string, key: string, lat = 39.2) => ({
  geometry: { coordinates: [9.1, lat] },
  properties: { osm_type: "N", osm_id: 1, osm_key: key, osm_value: "x", name, city: "Cagliari", country: "Italy", countrycode: "IT" },
});
const answer = (reply: (url: URL) => unknown) => {
  const fetch = vi.fn(async (url: string) => Response.json(reply(new URL(url))));
  vi.stubGlobal("fetch", fetch);
  return fetch;
};
const box: [number, number, number, number] = [38.8, 8.1, 41.3, 9.8];

afterEach(() => vi.unstubAllGlobals());

describe("osmSuggest", () => {
  it("names the country in the app's language, puts streets last and drops repeats", async () => {
    answer(() => ({ features: [feature("Via Duomo", "highway"), feature("Duomo", "building"), feature("Duomo", "building", 39.3)] }));
    const places = await osmSuggest("Duomo", { lang: "pl" });
    expect(places.map((p) => p.name)).toEqual(["Duomo", "Via Duomo"]);
    expect(places[0].address).toBe("Cagliari, Włochy");
  });

  it("looks in the trip's region first and everywhere when nothing is there", async () => {
    const fetch = answer((url) => ({ features: url.searchParams.has("bbox") ? [] : [feature("Duomo di Milano", "building")] }));
    expect(await osmSuggest("Duomo di Milano", { bias: { lat: 40, lng: 9, box } })).toHaveLength(1);
    expect(new URL(fetch.mock.calls[0][0]).searchParams.get("bbox")).toBe("8.1,38.8,9.8,41.3");
  });
});

describe("osmSuggest away from the trip", () => {
  it("leaves out namesakes at the other end of the world, which the full search keeps", async () => {
    answer((url) => (url.host.includes("wikipedia") ? {} : { features: [feature("Oceanarium", "tourism", 54.7)] }));
    const bias = { lat: 38.7, lng: -9.1 };
    expect(await osmSuggest("Oceanarium", { bias })).toEqual([]);
    expect(await osmSuggest("Oceanarium")).toHaveLength(1);
    expect(await osmSearch("Oceanarium", { bias })).toHaveLength(1);
  });

  it("reaches farther for a trip that covers more ground", async () => {
    answer(() => ({ features: [feature("Koloseum", "leisure", 48)] })); // ~800 km north of Rome
    const rome = { lat: 41.9, lng: 12.5 };
    expect(await osmSuggest("Koloseum", { bias: rome })).toEqual([]);
    expect(await osmSuggest("Koloseum", { bias: { ...rome, reachM: 900_000 } })).toHaveLength(1);
  });

  it("uses the names on the signs, and English ones where the alphabet is another", async () => {
    const fetch = answer((url) => ({ features: [feature(url.searchParams.get("lang") === "en" ? "Wat Pho" : "วัดโพธิ์", "tourism")] }));
    expect((await osmSuggest("Wat Pho", { lang: "pl" }))[0].name).toBe("Wat Pho");
    expect(fetch).toHaveBeenCalledTimes(2);
    answer(() => ({ features: [feature("Torre de Belém", "tourism")] }));
    expect((await osmSuggest("Belem", { lang: "pl" }))[0].name).toBe("Torre de Belém");
  });

  it("names the city also when the map knows the district", async () => {
    const castle = feature("Castelo", "historic");
    answer(() => ({ features: [{ ...castle, properties: { ...castle.properties, district: "Alfama", city: "Lisboa", countrycode: "PT" } }] }));
    expect((await osmSuggest("Castelo", { lang: "pl" }))[0].address).toBe("Alfama, Lisboa, Portugalia");
  });
});

describe("airports", () => {
  const row = { a: { value: "http://www.wikidata.org/entity/Q465071" }, aLabel: { value: "Lotnisko Chopina" }, c: { value: "Point(20.967 52.166)" }, cc: { value: "PL" } };

  it("are found by the code on the ticket, wherever the trip goes", async () => {
    answer((url) => (url.host.includes("wikidata") ? { results: { bindings: [row, row] } } : { features: [feature("Wawu", "place")] }));
    const vietnam = { lat: 16, lng: 107, box };
    const places = await osmSuggest("WAW", { bias: vietnam, lang: "pl", anywhere: true });
    expect(places).toMatchObject([{ name: "Lotnisko Chopina (WAW)", address: "Polska", lat: 52.166, lng: 20.967 }]);
    expect((await osmSearch("WAW", { bias: vietnam })).map((p) => p.name)).toEqual(["Lotnisko Chopina (WAW)"]);
  });

  it("are found by name when the query says it is an airport, in any of the app's languages", async () => {
    const field = (name: string) => ({ ...feature(name, "aeroway", 41.8), properties: { ...feature(name, "aeroway").properties, osm_value: "aerodrome" } });
    const fetch = answer((url) => ({ features: url.searchParams.get("osm_tag") === "aeroway:aerodrome" ? [field("Aeroporto di Fiumicino")] : [] }));
    for (const query of ["lotnisko Fiumicino", "Fiumicino airport", "aeropuerto Fiumicino"]) {
      expect((await osmSuggest(query, { lang: "pl", anywhere: true })).map((p) => p.name)).toEqual(["Aeroporto di Fiumicino"]);
    }
    expect(new URL(fetch.mock.calls[0][0]).searchParams.get("q")).toBe("Fiumicino");
    answer(() => ({ features: [feature("Fiumicino", "place"), field("Aeroporto di Fiumicino")] }));
    expect((await osmSuggest("Fiumicino", { anywhere: true })).map((p) => p.name)[0]).toBe("Aeroporto di Fiumicino");
  });

  it("fall back to names when the code is unknown", async () => {
    answer((url) => (url.host.includes("wikidata") ? { results: { bindings: [] } } : { features: [feature("Zoo", "tourism")] }));
    expect((await osmSuggest("ZOO", { bias: { lat: -40, lng: 170 }, anywhere: true })).map((p) => p.name)).toEqual(["Zoo"]);
  });
});

describe("osmSearch", () => {
  it("adds a sight Wikipedia knows by that name, unless it is far from the trip", async () => {
    answer((url) =>
      url.host.includes("wikipedia")
        ? { query: { pages: { 1: { pageid: 7, index: 1, title: "Su Nuraxi (Barumini)", coordinates: [{ lat: 39.706, lon: 8.99 }] } } } }
        : { features: [feature("Strada del Nuraghe", "highway")] },
    );
    expect((await osmSearch("Nuraghe Barumini", { bias: { lat: 40, lng: 9 } })).map((p) => p.name)).toEqual(["Su Nuraxi (Barumini)", "Strada del Nuraghe"]);
    expect((await osmSearch("Nuraghe Barumini", { bias: { lat: 10, lng: 100 } })).map((p) => p.name)).toEqual(["Strada del Nuraghe"]);
  });
});

describe("osmArea", () => {
  it("reads the region's box as south, west, north, east", async () => {
    answer(() => [{ lat: "40.09", lon: "9.03", boundingbox: ["38.8", "41.3", "8.1", "9.8"] }]);
    expect(await osmArea("Sardinia")).toEqual({ lat: 40.09, lng: 9.03, box });
  });
  it("tells a city from a region", async () => {
    const hit = { lat: "50.06", lon: "19.94", name: "Kraków" };
    answer(() => [{ ...hit, addresstype: "administrative" }, { ...hit, addresstype: "city" }]);
    expect(await osmArea("Kraków")).toMatchObject({ city: true });
    answer(() => [{ ...hit, name: "Malta", addresstype: "country" }]);
    expect(await osmArea("Malta")).not.toHaveProperty("city");
  });
  it("does not take a shop for a destination", async () => {
    const hit = { lat: "18.5", lon: "-72.3", name: "Krakow", category: "shop" };
    answer(() => [hit]);
    expect(await osmArea("Krakow")).toBeUndefined();
    answer(() => [hit, { ...hit, lat: "50.06", category: "boundary" }]);
    expect(await osmArea("Krakow")).toMatchObject({ lat: 50.06 });
  });
  it("is undefined for a destination no map knows", async () => {
    answer(() => []);
    expect(await osmArea("Somewhere warm")).toBeUndefined();
  });
});

describe("osmNearby in the app's language", () => {
  const museum = { type: "node", id: 1, lat: 38.7, lon: -9.2, tags: { name: "Museu", "name:pl": "Muzeum", tourism: "museum", description: "Um museu", wikipedia: "pt:Museu da Marioneta" } };
  const ask = (lang?: "pl") => osmNearby({ center: { lat: 38.7, lng: -9.2 }, radiusM: 1000, lang });
  it("leaves out a description in another language; Claude still gets it", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ elements: [museum] })));
    expect((await ask("pl"))[0]).toMatchObject({ name: "Muzeum", editorialSummary: "Wikipedia: Museu da Marioneta" });
    expect((await ask())[0]).toMatchObject({ name: "Museu", editorialSummary: "Um museu" });
    vi.unstubAllGlobals();
  });
});
