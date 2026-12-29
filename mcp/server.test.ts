import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Runs the real MCP server the way Claude Code does (Bun over stdio) against a temporary
 * TRIPDECK_HOME. Only tools that need no network are called.
 */

function findBun(): string | undefined {
  const candidates = [
    process.env.BUN_PATH,
    path.join(os.homedir(), ".bun", "bin", process.platform === "win32" ? "bun.exe" : "bun"),
    "bun",
  ];
  return candidates.find((c) => c && spawnSync(c, ["--version"]).status === 0);
}

const bun = findBun();
const home = fs.mkdtempSync(path.join(os.tmpdir(), "tripdeck-mcp-test-"));
let client: Client;

const call = async (name: string, args: Record<string, unknown> = {}) => {
  const res = (await client.callTool({ name, arguments: args })) as { content: { text: string }[]; isError?: boolean };
  return { text: res.content.map((c) => c.text).join("\n"), isError: !!res.isError };
};
const ok = async (name: string, args: Record<string, unknown> = {}) => {
  const res = await call(name, args);
  if (res.isError) throw new Error(`${name} failed: ${res.text}`);
  return res.text;
};
const idIn = (text: string, label: RegExp) => text.match(label)![1];

describe.skipIf(!bun)("MCP server", () => {
  beforeAll(async () => {
    // Keep storage on the temporary folder: no Google token, OneDrive hidden.
    fs.writeFileSync(path.join(home, "config.json"), JSON.stringify({ storage: "local" }));
    const env = Object.fromEntries(
      Object.entries(process.env).filter((e): e is [string, string] => e[1] !== undefined && !/^OneDrive/i.test(e[0])),
    );
    client = new Client({ name: "tripdeck-test", version: "1.0.0" });
    await client.connect(
      new StdioClientTransport({
        command: bun!,
        args: [path.join(process.cwd(), "mcp", "server.ts")],
        env: { ...env, TRIPDECK_HOME: home, GOOGLE_MAPS_API_KEY: "", ANTHROPIC_API_KEY: "" },
        stderr: "pipe",
      }),
    );
  }, 30_000);

  afterAll(async () => {
    await client?.close();
    fs.rmSync(home, { recursive: true, force: true });
  });

  it("lists every documented tool and prompt", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(
      [
        "add_expense",
        "add_item",
        "audit_trip",
        "climate",
        "create_trip",
        "get_item",
        "get_trip",
        "list_trips",
        "move_day",
        "move_item",
        "nearby_places",
        "optimize_day",
        "remove_expense",
        "remove_item",
        "reorder_day",
        "save_dive_log",
        "save_dive_prep",
        "save_emergency",
        "save_entry_check",
        "search_places",
        "set_cover",
        "set_entry_done",
        "set_leg",
        "set_outline",
        "trip_summary",
        "update_item",
        "update_packing",
        "update_tasks",
        "update_trip",
        "write_journal",
      ].sort(),
    );
    const { prompts } = await client.listPrompts();
    expect(prompts.map((p) => p.name).sort()).toEqual(["entry-requirements", "import-bookings", "plan-day"]);
    expect(client.getInstructions()).toContain("list_trips");
  });

  it("asks for a picture of a trip without one, and saves only plain shapes", async () => {
    const created = await ok("create_trip", { name: "Cover test", destination: "Vietnam" });
    expect(created).toContain("set_cover");
    const trip_id = idIn(created, /trip_id ([\w-]+)/);
    expect(await ok("list_trips")).toContain("no picture yet");
    // Only along with a change: a question about the trip must not write to it.
    expect(await ok("get_trip", { trip_id })).toContain("not when they only ask a question");
    const sky = ["#fde047", "#fb923c", "#e11d48"];
    const bad = await call("set_cover", { trip_id, sky, back: "<script>alert(1)</script>" });
    expect(bad).toMatchObject({ isError: true, text: expect.stringContaining("<script> is not allowed") });
    await ok("set_cover", { trip_id, sky, back: '<circle cx="8" cy="20" r="6" fill="#047857"/>' });
    expect(await ok("get_trip", { trip_id })).not.toContain("set_cover");
    expect(await ok("list_trips")).not.toContain("no picture yet");
    fs.rmSync(path.join(home, "trips", `${trip_id}.json`));
  });

  it("plans a trip end to end and flags flying too soon after diving", async () => {
    expect(await ok("list_trips")).toMatch(/No trips yet/);

    const created = await ok("create_trip", { name: "Malta test", destination: "Malta", start_date: "2026-11-21", days: 2 });
    const tripId = idIn(created, /trip_id ([\w-]+)/);

    const dive = idIn(
      await ok("add_item", {
        trip_id: tripId,
        day: 1,
        type: "dive",
        title: "Cirkewwa wrecks",
        start_time: "09:00",
        duration_min: 240,
        dive: { dives: 2, max_depth_m: 30, gas: "nitrox" },
      }),
      /\[([\w-]+)\]/,
    );
    await ok("add_item", { trip_id: tripId, day: 1, type: "food", title: "Lunch" });
    await ok("add_item", {
      trip_id: tripId,
      day: 2,
      type: "transport",
      title: "Flight home",
      start_time: "06:00",
      transport: { kind: "flight", from: "MLA", to: "KRK" },
    });

    const plan = await ok("get_trip", { trip_id: tripId });
    expect(plan).toContain("Cirkewwa wrecks");
    expect(plan).toMatch(/18 h/); // repetitive dives → 18 h no-fly window

    // The web app reads the same file.
    const saved = JSON.parse(fs.readFileSync(path.join(home, "trips", `${tripId}.json`), "utf8"));
    expect(saved.days[0].itemIds).toHaveLength(2);

    await ok("move_item", { trip_id: tripId, item_id: dive, day: 0 });
    expect(await ok("get_trip", { trip_id: tripId })).not.toMatch(/18 h/);

    await ok("remove_item", { trip_id: tripId, item_id: dive });
    expect(await ok("list_trips")).toMatch(/Malta test.*2 days · 2 cards/);
  });

  it("starts an early plan without dates and fills it in later", async () => {
    const created = await ok("create_trip", { name: "Japan someday", destination: "Japan", timing: "spring 2027" });
    expect(created).toMatch(/dates open \(roughly: spring 2027; no days yet/);
    const tripId = idIn(created, /trip_id ([\w-]+)/);
    await ok("add_item", { trip_id: tripId, day: 0, type: "place", title: "Fushimi Inari" });

    const plan = await ok("get_trip", { trip_id: tripId });
    expect(plan).toContain("## Early plan – dates open");
    expect(plan).toContain("Fushimi Inari");
    expect(await ok("list_trips")).toMatch(/Japan someday.*dates open · 1 cards/);

    // Days before dates, then the dates themselves.
    expect(await ok("update_trip", { trip_id: tripId, add_days: 2, timing: "April 2027, about 10 days" })).toMatch(
      /roughly: April 2027, about 10 days; 2 days, undated/,
    );
    expect((await call("update_trip", { trip_id: tripId, end_date: "2027-04-10" })).isError).toBe(true);
    expect(await ok("update_trip", { trip_id: tripId, start_date: "2027-04-01", end_date: "2027-04-10" })).toMatch(
      /2027-04-01 → 2027-04-10 \(10 days\)/,
    );
    const saved = JSON.parse(fs.readFileSync(path.join(home, "trips", `${tripId}.json`), "utf8"));
    expect(saved.startDate).toBe("2027-04-01");
    expect(saved.timing).toBeUndefined();

    // Expenses: spent against the plan, and the trip in numbers.
    expect((await call("add_expense", { trip_id: tripId, amount: "350" })).isError).toBe(true);
    expect(await ok("add_expense", { trip_id: tripId, amount: "€12", kind: "food", day: 1, note: "Ramen" })).toMatch(/Spent so far: €12/);
    const withExpense = await ok("get_trip", { trip_id: tripId });
    expect(withExpense).toMatch(/## Spent during the trip/);
    expect(withExpense).toMatch(/🍽️ €12 Ramen · day 1/);
    expect(await ok("trip_summary", { trip_id: tripId })).toMatch(/10 days, 0 nights in 0 stays · 0 places/);
    await ok("remove_expense", { trip_id: tripId, expense_id: idIn(withExpense, /\[expense ([\w-]+)\]/) });
    expect(await ok("get_trip", { trip_id: tripId })).not.toMatch(/Spent during the trip/);

    const meet = await ok("add_item", {
      trip_id: tripId,
      day: 1,
      title: "Boat dive",
      type: "dive",
      start_time: "08:30",
      meeting: { time: "07:30", place: "Dive centre", lat: 35.1, lng: 135.7 },
    });
    const meetId = idIn(meet, /\[([\w-]+)\]/);
    expect(await ok("get_item", { trip_id: tripId, item_id: meetId })).toContain("meet: 07:30 · Dive centre (35.10000, 135.70000)");
    await ok("update_item", { trip_id: tripId, item_id: meetId, meeting: null });
    expect(await ok("get_item", { trip_id: tripId, item_id: meetId })).not.toContain("meet:");
    // A package: one price on two cards.
    await ok("update_item", { trip_id: tripId, item_id: meetId, booking: { provider: "Divers", reference: "PKG", price: "€100" } });
    const second = idIn(await ok("add_item", { trip_id: tripId, day: 2, title: "Second dive", type: "dive", booking: { part_of: meetId } }), /\[([\w-]+)\]/);
    expect(await ok("get_item", { trip_id: tripId, item_id: second })).toContain(`part of the booking on [${meetId}]`);
    expect((await call("update_item", { trip_id: tripId, item_id: meetId, booking: { part_of: second } })).isError).toBe(true);
    await ok("remove_item", { trip_id: tripId, item_id: second });
    await ok("remove_item", { trip_id: tripId, item_id: meetId });
    expect(await ok("update_packing", { trip_id: tripId, add: [{ label: "Snorkel", group: "dive" }] })).toBe("Packing list: 0 of 1 packed.");
    const snorkel = idIn(await ok("get_trip", { trip_id: tripId }), /☐ Snorkel \[([\w-]+)\]/);
    expect(await ok("update_packing", { trip_id: tripId, tick: [snorkel] })).toBe("Packing list: 1 of 1 packed.");
    expect((await call("update_packing", { trip_id: tripId, remove: ["nope"] })).isError).toBe(true);
    await ok("update_packing", { trip_id: tripId, remove: [snorkel] });
    await ok("write_journal", { trip_id: tripId, day: 1, note: "Calm sea." });
    await ok("write_journal", { trip_id: tripId, day: 1, note: "Great lunch." });
    expect(await ok("get_trip", { trip_id: tripId })).toContain("- Day 1: Calm sea. Great lunch.");
    await ok("write_journal", { trip_id: tripId, day: 1, note: "", replace: true });
    expect(await ok("get_trip", { trip_id: tripId })).not.toContain("## Journal");
    expect((await call("write_journal", { trip_id: tripId, day: 99, note: "x" })).isError).toBe(true);

    await ok("update_trip", { trip_id: tripId, travellers: ["Ala", "Bartek"] });
    const shared = await ok("add_expense", { trip_id: tripId, amount: "€40", paid_by: "ala" });
    expect(await ok("get_trip", { trip_id: tripId })).toContain("💸 Bartek owes Ala €20");
    expect((await call("add_expense", { trip_id: tripId, amount: "€4", paid_by: "Nobody" })).isError).toBe(true);
    expect((await call("update_trip", { trip_id: tripId, travellers: ["Bartek"] })).isError).toBe(true);
    const nobodys = await ok("add_expense", { trip_id: tripId, amount: "€60" });
    await ok("update_trip", { trip_id: tripId, main_payer: "bartek" });
    expect(await ok("get_trip", { trip_id: tripId })).toMatch(/Bartek paid unless said otherwise[^]*💸 Ala owes Bartek €10/);
    expect((await call("update_trip", { trip_id: tripId, main_payer: "Nobody" })).isError).toBe(true);
    await ok("update_trip", { trip_id: tripId, main_payer: "" });
    for (const added of [shared, nobodys]) await ok("remove_expense", { trip_id: tripId, expense_id: idIn(added, /\[([\w-]+)\]/) });
    await ok("update_trip", { trip_id: tripId, travellers: [] });

    // The route in broad strokes, laid over the days.
    expect(
      await ok("set_outline", {
        trip_id: tripId,
        stops: [
          { name: "Kyoto", days: 4, lat: 35.01, lng: 135.77 },
          { name: "Tokyo", days: 8, lat: 35.68, lng: 139.76 },
        ],
        make_days: true,
      }),
    ).toMatch(/Outline: Kyoto 4 → Tokyo 8 – 12 days; the trip now has 12 days, labelled/);
    const outlined = await ok("get_trip", { trip_id: tripId });
    expect(outlined).toContain("## Route outline");
    expect(outlined).toMatch(/## Day 5 · .* · Tokyo/);
    await ok("update_trip", { trip_id: tripId, day_label: { day: 5, label: "Hakone" } });
    expect(await ok("get_trip", { trip_id: tripId })).toMatch(/## Day 5 · .* · Hakone/);
    expect(await ok("set_outline", { trip_id: tripId, stops: [] })).toBe("Removed the outline.");
    await ok("update_trip", { trip_id: tripId, end_date: "2027-04-10" });

    // And open again.
    expect(await ok("update_trip", { trip_id: tripId, dates_open: true })).toMatch(/dates open .*10 days, undated/);
    expect((await call("create_trip", { name: "x", destination: "x", start_date: "2027-01-01" })).isError).toBe(true);
    await ok("remove_item", { trip_id: tripId, item_id: idIn(plan, /Fushimi Inari \[([\w-]+)\]/) });
  });

  it("keeps the mix and shows the coach's dive preparation on the card", async () => {
    const tripId = idIn(await ok("create_trip", { name: "Dahab", destination: "Dahab", start_date: "2026-11-14", days: 3 }), /trip_id ([\w-]+)/);
    const dive = idIn(
      await ok("add_item", { trip_id: tripId, day: 2, type: "dive", title: "Canyon", dive: { dives: 1, max_depth_m: 30, gas: "nitrox", mix: "EAN32" } }),
      /\[([\w-]+)\]/,
    );
    const food = idIn(await ok("add_item", { trip_id: tripId, day: 2, type: "food", title: "Lunch" }), /\[([\w-]+)\]/);
    expect(await ok("get_trip", { trip_id: tripId })).toContain("1 dive(s), max 30 m, EAN32");

    const url = `http://localhost:3001/trips/${tripId}#card-${dive}`;
    expect(await ok("save_dive_prep", { trip_id: tripId, item_id: dive, status: "check", summary: "Deepest so far 24 m: do a 25 m dive first.", url })).toBe(
      '"Canyon": check prep.',
    );
    expect(await ok("get_trip", { trip_id: tripId })).toContain(`dive prep: check prep – Deepest so far 24 m: do a 25 m dive first. (${url})`);
    // The full text is kept for the phone, also when the verdict is saved again without it.
    await ok("save_dive_prep", { trip_id: tripId, item_id: dive, status: "check", summary: "Deepest so far 24 m.", url, details: "- Max 25 m\n- 50 bar reserve" });
    await ok("save_dive_prep", { trip_id: tripId, item_id: dive, status: "check", summary: "Deepest so far 24 m: do a 25 m dive first.", url });
    expect(await ok("get_trip", { trip_id: tripId })).toContain("full text saved");

    // Changing the dive keeps the preparation and the mix unless a new mix is given.
    await ok("update_item", { trip_id: tripId, item_id: dive, dive: { dives: 2, max_depth_m: 28 } });
    const saved = JSON.parse(fs.readFileSync(path.join(home, "trips", `${tripId}.json`), "utf8")).items[dive].dive;
    expect(saved).toMatchObject({ dives: 2, maxDepthM: 28, gas: "nitrox", mix: "EAN32", prep: { status: "check", url, details: "- Max 25 m\n- 50 bar reserve" } });
    // What is left out stays (the depth); "" clears the mix.
    await ok("update_item", { trip_id: tripId, item_id: dive, dive: { dives: 2, mix: "" } });
    expect(await ok("get_trip", { trip_id: tripId })).toContain("2 dive(s), max 28 m, nitrox");

    expect((await call("save_dive_prep", { trip_id: tripId, item_id: dive, status: "ready" })).text).toContain("short summary");
    expect((await call("save_dive_prep", { trip_id: tripId, item_id: dive, status: "ready", summary: "x", url: "javascript:alert(1)" })).isError).toBe(true);
    expect((await call("save_dive_prep", { trip_id: tripId, item_id: food, status: "ready", summary: "x" })).text).toContain("not a dive card");
    expect(await ok("save_dive_prep", { trip_id: tripId, item_id: dive, status: "none" })).toBe('Removed the preparation from "Canyon".');
    expect(await ok("get_trip", { trip_id: tripId })).not.toContain("dive prep:");
  });

  it("adds up the prices under Budget, paid apart, against a limit", async () => {
    const tripId = idIn(
      await ok("create_trip", { name: "Gozo budget", destination: "Malta", start_date: "2027-05-01", days: 2 }),
      /\[trip_id ([\w-]+)\]/,
    );
    await ok("add_item", { trip_id: tripId, day: 1, type: "stay", title: "Farmhouse", booking: { price: "€420", paid: true } });
    await ok("add_item", { trip_id: tripId, day: 2, type: "food", title: "Dinner", booking: { price: "40 EUR" } });
    await ok("add_item", { trip_id: tripId, day: 2, type: "activity", title: "Kayak", booking: { price: "1500" } });
    await ok("update_trip", { trip_id: tripId, budget_limit: 400 });

    const plan = await ok("get_trip", { trip_id: tripId });
    expect(plan).toContain("## Budget");
    expect(plan).toContain("Total €460 · €420 paid · €40 to pay · €60 over €400 (EUR)");
    expect(plan).toContain("Per day (stays spread over their nights): day 1 €420, day 2 €40");
    expect(plan).toMatch(/Price without a currency, not counted: Kayak .* "1500"/);
    expect(plan).toContain("booked: €420 (paid)");
  });

  it("adds a scooter rental that shows on every day until it goes back", async () => {
    const created = await ok("create_trip", { name: "Chiang Mai", destination: "Thailand", start_date: "2027-01-14", days: 4 });
    const tripId = idIn(created, /trip_id ([\w-]+)/);
    expect(
      await ok("add_item", {
        trip_id: tripId,
        day: 1,
        type: "rental",
        title: "Honda ADV 160",
        start_time: "18:00",
        rental: { vehicle: "scooter", days: 2, return_time: "18:00" },
        booking: { reference: "#2202", price: "6127.65 THB" },
      }),
    ).toContain("🛵");

    const plan = await ok("get_trip", { trip_id: tripId });
    expect(plan).toContain("scooter rental, 2 day(s), return by 18:00");
    expect(plan).toMatch(/Day 2[^#]*Has rental: Honda ADV 160 \[[\w-]+\] until Sat 16 Jan/);
    expect(plan).toMatch(/Day 3[^#]*Return rental today: Honda ADV 160 \[[\w-]+\] by 18:00/);
    expect(plan).not.toMatch(/Day 4[^#]*rental/i);
  });

  it("keeps the places an organised tour visits, apart from its pick-up point", async () => {
    const created = await ok("create_trip", { name: "Yucatán", destination: "Mexico", start_date: "2027-02-20", days: 1 });
    const tripId = idIn(created, /trip_id ([\w-]+)/);
    const tour = idIn(
      await ok("add_item", {
        trip_id: tripId,
        day: 1,
        type: "activity",
        title: "Chichén Itzá tour",
        lat: 21.162,
        lng: -86.823,
        tour_stops: [
          { name: "Chichén Itzá", lat: 20.6843, lng: -88.5678 },
          { name: "Valladolid", lat: 20.6896, lng: -88.2011 },
        ],
      }),
      /\[([\w-]+)\]/,
    );
    expect(await ok("get_trip", { trip_id: tripId })).toContain("tour visits: Chichén Itzá → Valladolid");

    // The pick-up point stays the card's location, so travel times still go there.
    const saved = JSON.parse(fs.readFileSync(path.join(home, "trips", `${tripId}.json`), "utf8"));
    expect(saved.items[tour].location).toMatchObject({ lat: 21.162, lng: -86.823 });
    expect(saved.items[tour].tour.stops[1]).toEqual({ name: "Valladolid", location: { lat: 20.6896, lng: -88.2011 } });

    await ok("update_item", { trip_id: tripId, item_id: tour, tour_stops: [] });
    expect(await ok("get_trip", { trip_id: tripId })).not.toContain("tour visits");
  });

  it("clears a fixed time, keeps a flight's arrival and the legs entered by hand", async () => {
    const created = await ok("create_trip", { name: "Islands", destination: "Thailand", start_date: "2027-01-29", days: 1 });
    const tripId = idIn(created, /trip_id ([\w-]+)/);
    const add = async (args: Record<string, unknown>) =>
      idIn(await ok("add_item", { trip_id: tripId, day: 1, ...args }), /\[([\w-]+)\]/);
    const flight = await add({
      type: "transport",
      title: "Flight URT → DMK",
      lat: 9.134,
      lng: 99.143,
      start_time: "13:25",
      duration_min: 75,
      transport: { kind: "flight", number: "FD 3240", to_lat: 13.918, to_lng: 100.601 },
    });
    const hotel = await add({ type: "stay", title: "Hotel", lat: 13.743, lng: 100.53, start_time: "14:00" });

    let plan = await ok("get_trip", { trip_id: tripId });
    expect(plan).toContain("arrives at  (13.91800, 100.60100)");
    expect(plan).not.toMatch(/after the fixed start/); // a stay's time is a check-in, not an appointment

    // Changing other transport details keeps the arrival; "" removes a fixed time.
    await ok("update_item", { trip_id: tripId, item_id: flight, transport: { kind: "flight", number: "FD 3241" } });
    await ok("update_item", { trip_id: tripId, item_id: hotel, start_time: "" });
    const saved = JSON.parse(fs.readFileSync(path.join(home, "trips", `${tripId}.json`), "utf8"));
    expect(saved.items[flight].transport).toMatchObject({ number: "FD 3241", toLocation: { lat: 13.918, lng: 100.601 } });
    expect(saved.items[hotel].startTime).toBeUndefined();
    plan = await ok("get_trip", { trip_id: tripId });
    expect(plan).toContain("Hotel [");
    expect(plan).not.toMatch(/Hotel \[[\w-]+\] 🔒/);

    await ok("set_leg", { trip_id: tripId, from_item_id: flight, to_item_id: hotel, mode: "BOAT", minutes: 33 });
    const optimized = await ok("optimize_day", { trip_id: tripId, day: 1, mode: "FERRY" });
    expect(optimized).toMatch(/Flight URT → DMK: Hotel 33m/);
  });

  it("lists the public-transport lines the board found for a leg", async () => {
    const created = await ok("create_trip", { name: "Bangkok", destination: "Thailand", start_date: "2027-01-11", days: 1 });
    const tripId = idIn(created, /trip_id ([\w-]+)/);
    const add = async (args: Record<string, unknown>) =>
      idIn(await ok("add_item", { trip_id: tripId, day: 1, ...args }), /\[([\w-]+)\]/);
    const airport = await add({ type: "transport", title: "Landed", lat: 13.6819, lng: 100.74687, start_time: "12:15", duration_min: 30 });
    const hotel = await add({ type: "stay", title: "Hotel", lat: 13.71842, lng: 100.52195 });
    await ok("set_leg", { trip_id: tripId, from_item_id: airport, to_item_id: hotel, mode: "TRANSIT" });

    // The board saves routes it fetched into the trip; do the same here.
    const file = path.join(home, "trips", `${tripId}.json`);
    const saved = JSON.parse(fs.readFileSync(file, "utf8"));
    saved.legs[`${airport}>${hotel}`].result = {
      key: "TRANSIT|13.68190,100.74687|13.71842,100.52195",
      at: "2027-01-11 12:45",
      durationSec: 4200,
      distanceM: 32000,
      walkMin: 12,
      transit: [
        { vehicle: "HEAVY_RAIL", line: "ARL", from: "Suvarnabhumi", to: "Phaya Thai", stops: 7, departs: "12:53" },
        { vehicle: "SUBWAY", line: "Silom", from: "Siam", to: "Surasak", stops: 5 },
      ],
    };
    fs.writeFileSync(file, JSON.stringify(saved));

    const plan = await ok("get_trip", { trip_id: tripId });
    expect(plan).toContain(
      "via 12:53 🚆 ARL: Suvarnabhumi → Phaya Thai (7 stops) → 🚇 Silom: Siam → Surasak (5 stops) · 🚶 12 min on foot · timetable for 2027-01-11 12:45",
    );
    expect(plan).not.toContain("typical week");

    // Planned on a recent week while the trip's timetables are not out: said once, above the days.
    saved.legs[`${airport}>${hotel}`].result.sampledOn = "2026-10-26";
    fs.writeFileSync(file, JSON.stringify(saved));
    const sampled = await ok("get_trip", { trip_id: tripId });
    expect(sampled).toContain("(5 stops) · 🚶 12 min on foot · typical week\n");
    expect(sampled).toMatch(/not published yet, so legs marked "typical week"[^\n]*\n\n## Day 1/);
    expect(sampled.match(/not published yet/g)).toHaveLength(1);
  });

  it("lists what is still to sort out and where each night is spent", async () => {
    const created = await ok("create_trip", { name: "North", destination: "Thailand", start_date: "2027-01-14", days: 3 });
    const tripId = idIn(created, /trip_id ([\w-]+)/);
    const add = async (day: number, args: Record<string, unknown>) =>
      idIn(await ok("add_item", { trip_id: tripId, day, ...args }), /\[([\w-]+)\]/);
    await add(1, { type: "stay", title: "Hongkhao Village", lat: 18.76, lng: 99.0, stay_nights: 1 });
    const dives = await add(2, { type: "activity", title: "Big Blue Best-Of", booking: { provider: "Big Blue", status: "pending" } });
    const ferry = await add(2, { type: "transport", title: "Ferry", transport: { kind: "ferry" }, booking: { status: "todo" } });

    const plan = await ok("get_trip", { trip_id: tripId });
    expect(plan).toContain(
      "## To sort out\n- Big Blue Best-Of (day 2): waiting for confirmation\n- Ferry (day 2): to book\n",
    );
    expect(plan).toMatch(/Night: Hongkhao Village \[[\w-]+\] \(night 1 of 1\)/);
    // Day 2 ends on the ferry, so its night is on the way; nothing is missing.
    expect(plan).toMatch(/Night: on the way – Ferry/);
    expect(plan).toContain("status: ⏳ Waiting for confirmation");

    // A book-by date puts it first, with the date; "" clears it.
    await ok("update_item", { trip_id: tripId, item_id: ferry, booking: { book_by: "2027-01-05" } });
    const byDate = await ok("get_trip", { trip_id: tripId });
    expect(byDate).toContain("## To sort out\n- Ferry (day 2): to book – by 2027-01-05\n- Big Blue Best-Of");
    expect(byDate).toContain("book by 2027-01-05");
    await ok("update_item", { trip_id: tripId, item_id: ferry, booking: { book_by: "" } });
    expect(await ok("get_trip", { trip_id: tripId })).not.toContain("book by");

    await ok("update_item", { trip_id: tripId, item_id: dives, booking: { status: "confirmed" } });
    const confirmed = await ok("get_trip", { trip_id: tripId });
    expect(confirmed).not.toContain("Big Blue Best-Of (day 2): waiting");
    // Confirmed with Big Blue, but its booking number is still to be filled in.
    expect(confirmed).toContain("- Big Blue Best-Of (day 2): no booking number yet");
    // The operator gives no number: with the user's consent, it stops asking; false undoes it.
    await ok("update_item", { trip_id: tripId, item_id: dives, booking: { no_reference: true } });
    const noNumber = await ok("get_trip", { trip_id: tripId });
    expect(noNumber).not.toContain("Big Blue Best-Of (day 2): no booking number yet");
    expect(noNumber).toContain("no booking number (the operator gives none)");
    await ok("update_item", { trip_id: tripId, item_id: dives, booking: { no_reference: false } });
    expect(await ok("get_trip", { trip_id: tripId })).toContain("- Big Blue Best-Of (day 2): no booking number yet");
    await ok("update_item", { trip_id: tripId, item_id: dives, booking: { reference: "BBD-001595" } });
    expect(await ok("get_trip", { trip_id: tripId })).not.toContain("Big Blue Best-Of (day 2)");
  });

  it("keeps the travellers' passports for the entry check", async () => {
    const created = await ok("create_trip", { name: "Visa", destination: "Japan", start_date: "2027-03-01", days: 2 });
    const tripId = idIn(created, /trip_id ([\w-]+)/);
    expect(await ok("get_trip", { trip_id: tripId })).toContain("## Entry & paperwork\nPassports: not set. Not checked yet");

    await ok("update_trip", { trip_id: tripId, passports: ["PL", "DE"] });
    expect(await ok("get_trip", { trip_id: tripId })).toContain("Passports: Poland, Germany. Not checked yet");
    expect((await call("update_trip", { trip_id: tripId, passports: ["XX"] })).isError).toBe(true);
  });

  it("saves researched entry rules, lists what to do and ticks it off", async () => {
    const created = await ok("create_trip", { name: "Seoul", destination: "South Korea", start_date: "2027-04-10", days: 5 });
    const tripId = idIn(created, /trip_id ([\w-]+)/);
    const countries = [
      {
        code: "kr",
        from: "2027-04-10",
        to: "2027-04-14",
        summary: "No visa needed for up to 90 days",
        requirements: [
          { kind: "visa", level: "ok", title: "Visa-free for 90 days" },
          { kind: "arrival_form", level: "action", title: "K-ETA or e-Arrival card", due_by: "2027-04-07", url: "https://www.k-eta.go.kr/portal/apply" },
          { kind: "passport", level: "warn", title: "Passport valid for the whole stay", url: "https://visa-agency.example/korea" },
        ],
        sources: [{ title: "K-ETA", url: "https://www.k-eta.go.kr/portal/" }],
      },
    ];
    // Without passports on the trip or in the call, it asks for them.
    expect((await call("save_entry_check", { trip_id: tripId, countries })).text).toMatch(/no passports yet/);

    const saved = await ok("save_entry_check", { trip_id: tripId, passports: ["PL"], countries });
    expect(saved).toBe("Saved entry rules for 🇰🇷 South Korea (passports: PL); 1 formality to do. Left out 1 link(s) not on a source's site.");
    let plan = await ok("get_trip", { trip_id: tripId });
    expect(plan).toContain("## To sort out\n- South Korea: K-ETA or e-Arrival card – by 2027-04-07\n");
    expect(plan).toContain("🇰🇷 South Korea 2027-04-10→2027-04-14: No visa needed for up to 90 days");
    expect(plan).toContain("📝 K-ETA or e-Arrival card [KR 2] (by 2027-04-07) https://www.k-eta.go.kr/portal/apply");
    expect(plan).toContain("⚠️ Passport valid for the whole stay\n");

    expect(await ok("set_entry_done", { trip_id: tripId, country: "kr", number: 2 })).toBe("Done: K-ETA or e-Arrival card.");
    plan = await ok("get_trip", { trip_id: tripId });
    expect(plan).not.toContain("- South Korea: K-ETA");
    expect(plan).toContain("☑️ done: K-ETA or e-Arrival card [KR 2]");
    // A new check keeps the tick; another passport makes the saved one out of date.
    await ok("save_entry_check", { trip_id: tripId, countries });
    await ok("update_trip", { trip_id: tripId, passports: ["PL", "US"] });
    plan = await ok("get_trip", { trip_id: tripId });
    expect(plan).toContain("☑️ done: K-ETA");
    expect(plan).toContain("⚠️ Out of date: the passports changed");
    expect((await call("set_entry_done", { trip_id: tripId, country: "KR", number: 9 })).isError).toBe(true);
  });

  it("rides a rented scooter only while it is rented", async () => {
    const created = await ok("create_trip", {
      name: "Loop",
      destination: "Thailand",
      start_date: "2027-01-14",
      days: 2,
      default_mode: "TWO_WHEELER",
    });
    const tripId = idIn(created, /trip_id ([\w-]+)/);
    await ok("add_item", { trip_id: tripId, day: 1, type: "place", title: "Airport", lat: 18.77, lng: 98.97 });
    await ok("add_item", { trip_id: tripId, day: 1, type: "stay", title: "Hotel", lat: 18.76, lng: 99.0 });
    await ok("add_item", {
      trip_id: tripId,
      day: 1,
      type: "rental",
      title: "Scooter",
      lat: 18.76,
      lng: 99.0,
      start_time: "18:00",
      rental: { vehicle: "scooter", days: 1 },
    });
    await ok("add_item", { trip_id: tripId, day: 2, type: "place", title: "Waterfall", lat: 19.11, lng: 98.77 });
    const plan = await ok("get_trip", { trip_id: tripId });
    expect(plan).toContain("default travel: 🛵 Scooter while rented, 🚗 Car otherwise");
    expect(plan).toMatch(/↓ 🚗 Car [^\n]*\n2\. 🏨 Hotel/); // landed, no scooter yet
    expect(plan).toMatch(/↓ 🛵 Scooter [^\n]*\n1\. 📍 Waterfall/);
  });

  it("takes the local arrival time from the ticket", async () => {
    const created = await ok("create_trip", { name: "Fly", destination: "Thailand", start_date: "2027-01-10", days: 2 });
    const tripId = idIn(created, /trip_id ([\w-]+)/);
    const flight = idIn(
      await ok("add_item", {
        trip_id: tripId,
        day: 2,
        type: "transport",
        title: "QR 834",
        lat: 25.27,
        lng: 51.6,
        start_time: "02:00",
        transport: { kind: "flight", to_lat: 13.69, to_lng: 100.75, arrival_time: "12:15" },
      }),
      /\[([\w-]+)\]/,
    );
    expect(await ok("get_trip", { trip_id: tripId })).toMatch(/QR 834 \[[\w-]+\] 🔒02:00–12:15/);

    await ok("update_item", {
      trip_id: tripId,
      item_id: flight,
      start_time: "21:00",
      transport: { kind: "flight", arrival_time: "06:00", arrival_next_day: true },
    });
    expect(await ok("get_trip", { trip_id: tripId })).toMatch(/🔒21:00–06:00 \+1/);

    const backwards = await call("update_item", {
      trip_id: tripId,
      item_id: flight,
      transport: { kind: "flight", arrival_time: "20:00" },
    });
    expect(backwards).toMatchObject({ isError: true, text: expect.stringMatching(/arrival_next_day/) });
  });

  it("changes a ferry's status without losing its route, and checks the plan in one call", async () => {
    const tripId = idIn(await ok("create_trip", { name: "Cozumel", destination: "Mexico", start_date: "2027-02-27", days: 2 }), /trip_id ([\w-]+)/);
    const ferry = idIn(
      await ok("add_item", {
        trip_id: tripId,
        day: 1,
        type: "transport",
        title: "Ferry to Cozumel",
        lat: 20.62,
        lng: -87.07,
        transport: { kind: "ferry", from: "Playa del Carmen", to: "Cozumel", number: "UL 1" },
        notes: "Not booked yet.",
      }),
      /\[([\w-]+)\]/,
    );
    await ok("add_item", {
      trip_id: tripId,
      day: 1,
      type: "stay",
      title: "Casa Mel",
      lat: 20.51,
      lng: -86.94,
      stay_nights: 1,
      booking: { provider: "Booking.com", price: "1669 PLN", status: "confirmed" },
    });

    const audit = await ok("audit_trip", { trip_id: tripId });
    expect(audit).toMatch(/# Check of Cozumel: \d+ to fix/);
    expect(audit).toMatch(/Ferry to Cozumel.*the notes say it is not booked yet, but its status is not set/);
    expect(audit).toMatch(/Ferry to Cozumel.*has no arrival place/);
    expect(audit).toMatch(/Casa Mel.*booked with Booking.com but has no booking number/);
    expect(await ok("get_trip", { trip_id: tripId })).toMatch(/Casa Mel \(day 1\): no booking number yet/);

    // Only the arrival is given: the rest of the ferry's details stay.
    await ok("update_item", { trip_id: tripId, item_id: ferry, booking: { status: "todo" }, transport: { kind: "ferry", to_lat: 20.51, to_lng: -86.95 } });
    const plan = await ok("get_trip", { trip_id: tripId });
    expect(plan).toMatch(/ferry UL 1 Playa del Carmen → Cozumel · arrives at/);
    expect(await ok("audit_trip", { trip_id: tripId })).not.toMatch(/Ferry to Cozumel.*(notes say|no arrival)/);
    // "" clears a detail.
    await ok("update_item", { trip_id: tripId, item_id: ferry, transport: { kind: "ferry", number: "" } });
    expect(await ok("get_trip", { trip_id: tripId })).toMatch(/ferry Playa del Carmen → Cozumel/);
  });

  it("shows long notes whole on request and changes only part of them", async () => {
    const tripId = idIn(await ok("create_trip", { name: "Notes", destination: "Mexico", start_date: "2027-02-15", days: 1 }), /trip_id ([\w-]+)/);
    const head = "Meet at Amigo Tours downtown, Isabel La Católica 61-A, at 05:15. ";
    const tail = "PIN in GYG app. Free cancellation until 05:30 14 Feb.";
    const notes = head + "x".repeat(200) + " " + tail;
    const tour = idIn(await ok("add_item", { trip_id: tripId, day: 1, type: "activity", title: "Tolantongo", notes }), /\[([\w-]+)\]/);

    // get_trip cuts long notes and says so; get_item shows them whole.
    const plan = await ok("get_trip", { trip_id: tripId });
    expect(plan).toContain(`more characters – get_item shows them all`);
    expect(plan).not.toContain(tail);
    const card = await ok("get_item", { trip_id: tripId, item_id: tour });
    expect(card).toContain(`Notes:\n${notes}`);
    expect(card).toContain("day 1");

    // A partial edit keeps what the agent never saw.
    await ok("update_item", {
      trip_id: tripId,
      item_id: tour,
      notes_edit: [{ old: "Amigo Tours downtown, Isabel La Católica 61-A", new: "La Casa de los Abuelos, Hamburgo 87" }],
      notes_append: "Old meeting point no longer valid.",
    });
    const saved = () => JSON.parse(fs.readFileSync(path.join(home, "trips", `${tripId}.json`), "utf8")).items[tour].notes;
    expect(saved()).toBe(notes.replace("Amigo Tours downtown, Isabel La Católica 61-A", "La Casa de los Abuelos, Hamburgo 87") + "\nOld meeting point no longer valid.");

    // Edits that do not match exactly once, or that clash with notes, change nothing.
    const before = saved();
    for (const args of [
      { notes_edit: [{ old: "Isabel La Católica", new: "?" }] },
      { notes_edit: [{ old: "x", new: "y" }] },
      { notes: "all new", notes_append: "more" },
      { notes_edit: [{ old: "PIN", new: "y".repeat(2000) }] },
    ]) {
      expect((await call("update_item", { trip_id: tripId, item_id: tour, ...args })).isError).toBe(true);
    }
    expect(saved()).toBe(before);

    // Appending to a card without notes starts them.
    const bare = idIn(await ok("add_item", { trip_id: tripId, day: 0, type: "place", title: "Bare" }), /\[([\w-]+)\]/);
    await ok("update_item", { trip_id: tripId, item_id: bare, notes_append: "First line." });
    expect(await ok("get_item", { trip_id: tripId, item_id: bare })).toContain("Ideas");
    expect(await ok("get_item", { trip_id: tripId, item_id: bare })).toContain("Notes:\nFirst line.");
  });

  it("keeps the instructions short enough to be read whole, safety first", async () => {
    const instructions = client.getInstructions()!;
    // Claude Code cuts them off after about 4,000 characters.
    expect(instructions.length).toBeLessThan(3800);
    expect(instructions.indexOf("no-fly")).toBeLessThan(1000);
  });

  it("marks the tools that can overwrite or delete something", async () => {
    const { tools } = await client.listTools();
    const destructive = tools.filter((t) => t.annotations?.destructiveHint).map((t) => t.name);
    expect(destructive.sort()).toEqual([
      "remove_expense",
      "remove_item",
      "save_dive_log",
      "save_dive_prep",
      "save_emergency", "save_entry_check",
      "set_cover",
      "set_outline",
      "update_item",
      "update_packing",
      "update_tasks",
      "update_trip",
      "write_journal",
    ]);
  });

  it("keeps own to-dos with their last day", async () => {
    const trip_id = idIn(await ok("create_trip", { name: "Tasks", destination: "Malta", start_date: "2027-03-01", days: 2 }), /trip_id ([\w-]+)/);
    const added = await ok("update_tasks", { trip_id, add: [{ title: "Buy a SIM card", due: "2027-02-20" }, { title: "Dentist" }] });
    expect(added).toMatch(/☐ Buy a SIM card \(by 2027-02-20\) \[[\w-]+\]/);
    const sim = idIn(added, /SIM card.*\[([\w-]+)\]/);
    expect(await ok("get_trip", { trip_id })).toContain(`[${sim}]`);
    await ok("update_tasks", { trip_id, tick: [sim], change: [{ id: sim, due: "" }] });
    expect(await ok("get_trip", { trip_id })).toContain("## Own to-dos done\n- ☑️ Buy a SIM card [");
    expect(await ok("update_tasks", { trip_id, remove: [sim] })).not.toContain("SIM");
    expect((await call("update_tasks", { trip_id, tick: ["nope"] })).isError).toBe(true);
  });

  it("holds the packing list against the baggage limits", async () => {
    const trip_id = idIn(await ok("create_trip", { name: "Bags", destination: "Malta", start_date: "2027-03-01", days: 2 }), /trip_id ([\w-]+)/);
    await ok("add_item", { trip_id, day: 1, type: "transport", title: "Short hop", start_time: "10:00", transport: { kind: "flight", bag_kg: 20, cabin_kg: 7 } });
    await ok("update_packing", { trip_id, add: [{ label: "Dive bag", group: "dive", weight_kg: 21.5 }, { label: "Camera", weight_kg: 3, cabin: true }] });
    const plan = await ok("get_trip", { trip_id });
    expect(plan).toContain("Dive bag · 21.5 kg [");
    expect(plan).toContain("Camera · 3 kg · cabin bag [");
    expect(plan).toContain("⚠️ Short hop: checked 21.5 of 20 kg – 1.5 kg too heavy");
    expect(await ok("audit_trip", { trip_id })).toContain("1.5 kg over the limit");
    const bag = idIn(plan, /Dive bag.*\[([\w-]+)\]/);
    expect(await ok("update_packing", { trip_id, set: [{ id: bag, weight_kg: 18 }] })).toContain("✅ Short hop: checked 18.0 of 20 kg");
    // Editing the flight keeps its limits.
    const flight = idIn(plan, /Short hop.*\[([\w-]+)\]/);
    await ok("update_item", { trip_id, item_id: flight, transport: { kind: "flight", number: "FD 123" } });
    expect(await ok("get_trip", { trip_id })).toContain("baggage per person: 20 kg + cabin 7 kg");
  });

  it("keeps a dive's site, preparation and dives apart from the dive centre", async () => {
    const trip_id = idIn(await ok("create_trip", { name: "Dives", destination: "Koh Tao", start_date: "2027-01-20", days: 3 }), /trip_id ([\w-]+)/);
    const id = idIn(
      await ok("add_item", {
        trip_id, day: 1, type: "dive", title: "Sail Rock", lat: 10.09, lng: 99.83, start_time: "09:00", start_unsure: true, duration_min: 240,
        dive: { dives: 2, max_depth_m: 28, gas: "air", site_lat: 9.945, site_lng: 99.99 },
      }),
      /\[([\w-]+)\]/,
    );
    await ok("save_dive_prep", { trip_id, item_id: id, status: "ready", summary: "Fine" });
    let plan = await ok("get_trip", { trip_id });
    expect(plan).toContain("dive site at (9.94500, 99.99000)");
    expect(plan).toContain("start time not confirmed yet");
    expect(plan).toContain("start time 09:00 not confirmed yet");
    expect(plan).not.toContain("prepared for an older plan");

    await ok("update_item", { trip_id, item_id: id, start_unsure: false, dive: { dives: 2, max_depth_m: 38 } });
    plan = await ok("get_trip", { trip_id });
    expect(plan).toContain("prepared for an older plan (changed: maxDepthM)");
    expect(plan).toContain("dive site at (9.94500, 99.99000)");
    expect(plan).not.toContain("not confirmed yet");
    expect(await ok("audit_trip", { trip_id })).toContain("was prepared for an older plan");

    await ok("save_dive_log", { trip_id, item_id: id, dives: [{ start: "9:12", max_depth_m: 28.4, duration_min: 47, profile: [[0, 0], [20, 28.4], [47, 0]] }] });
    await ok("update_item", { trip_id, item_id: id, dive: { dives: 2, center: "Divers" } });
    expect(await ok("get_trip", { trip_id })).toContain("dived: 09:12 28.4 m, 47 min");
    expect((await call("update_item", { trip_id, item_id: id, dive: { dives: 2, site_lat: 9 } })).isError).toBe(true);
    expect((await call("update_item", { trip_id, item_id: id, place_id: "osm:n1" })).text).toContain("search again");
  });

  it("says which other cards of the operator still have the old place", async () => {
    const trip_id = idIn(await ok("create_trip", { name: "Operator", destination: "Koh Tao", start_date: "2027-01-20", days: 3 }), /trip_id ([\w-]+)/);
    const card = { trip_id, type: "dive", lat: 10.17, lng: 99.78, dive: { dives: 2, center: "Big Blue" }, meeting: { place: "Old pier", lat: 10.08, lng: 99.82 } };
    const first = idIn(await ok("add_item", { ...card, day: 1, title: "Reef one" }), /\[([\w-]+)\]/);
    await ok("add_item", { ...card, day: 2, title: "Reef two" });
    expect(await ok("update_item", { trip_id, item_id: first, notes: "Bring a towel" })).not.toContain("same operator");
    const moved = await ok("update_item", { trip_id, item_id: first, meeting: { place: "New office", lat: 10.1, lng: 99.83 } });
    expect(moved).toContain('still has the old place on: "Reef two"');
  });

  it("says what a change did to the plan", async () => {
    const tripId = idIn(await ok("create_trip", { name: "Effects", destination: "Malta", start_date: "2027-03-01", days: 3 }), /trip_id ([\w-]+)/);
    const add = (args: Record<string, unknown>) => ok("add_item", { trip_id: tripId, ...args });
    const id = (text: string) => idIn(text, /\[([\w-]+)\]/);
    await add({ day: 1, type: "dive", title: "Two dives", start_time: "09:00", duration_min: 240, dive: { dives: 2 } });
    const added = await add({ day: 3, type: "transport", title: "Flight", start_time: "06:00", duration_min: 120, transport: { kind: "flight" } });
    expect(added).toContain("Now ends: day 3 ~08:00.");
    expect(added).not.toContain("warnings:");
    const flight = id(added);

    // Too soon after the dives: said at once, not only in the next get_trip.
    const sooner = await ok("move_item", { trip_id: tripId, item_id: flight, day: 2 });
    expect(sooner).toContain('Moved "Flight" to day 2.');
    expect(sooner).toContain("New or changed warnings:");
    expect(sooner).toMatch(/⚠️ Day 2, Flight: [^\n]*17h[^\n]*18 h/);
    const later = await ok("move_item", { trip_id: tripId, item_id: flight, day: 3 });
    expect(later).toMatch(/Warnings cleared: \d/);
    expect(later).not.toContain("New or changed");

    // A change that touches no time or warning adds nothing.
    expect(await ok("update_item", { trip_id: tripId, item_id: flight, notes: "Window seat" })).toBe('Updated "Flight".');
  });

  it("sets a leg only between cards that follow each other", async () => {
    const tripId = idIn(await ok("create_trip", { name: "Legs", destination: "Malta", start_date: "2027-03-01", days: 1 }), /trip_id ([\w-]+)/);
    const add = async (title: string, lat: number) =>
      idIn(await ok("add_item", { trip_id: tripId, day: 1, title, lat, lng: 14.4 }), /\[([\w-]+)\]/);
    const [a, b, c] = [await add("A", 35.9), await add("B", 35.91), await add("C", 35.92)];
    const skipped = await call("set_leg", { trip_id: tripId, from_item_id: a, to_item_id: c, mode: "WALK" });
    expect(skipped).toMatchObject({ isError: true, text: expect.stringContaining(`goes to "B" [${b}]`) });
    const last = await call("set_leg", { trip_id: tripId, from_item_id: c, to_item_id: a, mode: "WALK" });
    expect(last).toMatchObject({ isError: true, text: expect.stringContaining('No way starts at "C"') });
    expect(await ok("set_leg", { trip_id: tripId, from_item_id: a, to_item_id: b, mode: "FERRY", minutes: 33 })).toContain("33 min");
    expect(await ok("get_trip", { trip_id: tripId })).toContain("33");
  });

  it("splits a day between travellers named on the cards", async () => {
    const tripId = idIn(await ok("create_trip", { name: "Apart", destination: "Malta", start_date: "2027-03-01", days: 1 }), /trip_id ([\w-]+)/);
    await ok("update_trip", { trip_id: tripId, travellers: ["Ala", "Tomek"] });
    const add = async (title: string, lat: number, more: Record<string, unknown> = {}) =>
      idIn(await ok("add_item", { trip_id: tripId, day: 1, title, lat, lng: 14.4, ...more }), /\[([\w-]+)\]/);
    const yoga = await add("Yoga", 35.9, { who: ["Ala"], start_time: "09:00" });
    const boat = await add("Boat", 35.95, { who: ["Tomek"], start_time: "08:00" });
    const lunch = await add("Lunch", 35.92, { start_time: "13:00" });
    const plan = await ok("get_trip", { trip_id: tripId });
    expect(plan).toMatch(/Yoga .*only Ala/);
    expect(plan).toContain("Ala from Yoga:");
    expect(plan).toContain("Tomek from Boat:");
    // Both ways to lunch are legs of the plan; there is none between the two halves.
    await ok("set_leg", { trip_id: tripId, from_item_id: yoga, to_item_id: lunch, mode: "WALK" });
    await ok("set_leg", { trip_id: tripId, from_item_id: boat, to_item_id: lunch, mode: "FERRY", minutes: 25 });
    expect((await call("set_leg", { trip_id: tripId, from_item_id: yoga, to_item_id: boat, mode: "WALK" })).isError).toBe(true);
    expect(await ok("optimize_day", { trip_id: tripId, day: 1 })).toContain("splits up");
    expect(await call("update_item", { trip_id: tripId, item_id: lunch, who: ["Nobody"] })).toMatchObject({ isError: true });
    await ok("update_item", { trip_id: tripId, item_id: yoga, who: [] });
    expect(await ok("get_item", { trip_id: tripId, item_id: yoga })).not.toContain("only");
  });

  it("saves the emergency card with its sources, and keeps a policy's number to itself", async () => {
    const tripId = idIn(await ok("create_trip", { name: "Safe", destination: "Thailand", start_date: "2027-03-01", days: 2 }), /trip_id ([\w-]+)/);
    const hotel = idIn(await ok("add_item", { trip_id: tripId, day: 1, title: "Hotel", type: "stay", stay_phone: "+66 2 000 0000" }), /\[([\w-]+)\]/);
    const country = { code: "TH", numbers: [{ kind: "ambulance", phone: "1669" }], sources: [{ title: "Ministry", url: "https://example.org/a" }] };
    const saved = await ok("save_emergency", { trip_id: tripId, countries: [country], insurance: [{ policy: "SECRET-1" }] });
    expect(saved).toContain("ambulance 1669");
    expect(saved).toContain("policy saved");
    const plan = await ok("get_trip", { trip_id: tripId });
    expect(plan).toContain("Embassy in Thailand: missing");
    expect(plan).not.toContain("SECRET-1");
    const refused = async (args: Record<string, unknown>) => expect((await call("save_emergency", { trip_id: tripId, ...args })).isError).toBe(true);
    await refused({ countries: [{ ...country, sources: [] }] });
    await refused({ countries: [{ ...country, numbers: [{ kind: "police", phone: "javascript:alert(1)" }] }] });
    await refused({});
    // The rest of the stay is kept when one field changes.
    await ok("update_item", { trip_id: tripId, item_id: hotel, stay_local_name: "โรงแรม" });
    expect(await ok("get_item", { trip_id: tripId, item_id: hotel })).toMatch(/\+66 2 000 0000.*โรงแรม/);
  });

  it("refuses dates and times that do not exist, and calls that change nothing", async () => {
    const tripId = idIn(await ok("create_trip", { name: "Strict", destination: "Malta", start_date: "2028-02-29", days: 1 }), /trip_id ([\w-]+)/);
    const card = idIn(
      await ok("add_item", { trip_id: tripId, day: 1, title: "Card", start_time: "9:30", booking: { book_by: "2028-01-31" } }),
      /\[([\w-]+)\]/,
    );
    const before = await ok("get_trip", { trip_id: tripId });
    const refused = async (tool: string, args: Record<string, unknown>, why: RegExp) =>
      expect(await call(tool, { trip_id: tripId, ...args })).toMatchObject({ isError: true, text: expect.stringMatching(why) });

    await refused("update_trip", { start_date: "2026-13-45" }, /date that exists/);
    await refused("update_trip", { end_date: "2027-02-29" }, /date that exists/);
    await refused("update_trip", { day_start: { day: 1, time: "24:00" } }, /00:00 to 23:59/);
    await refused("update_item", { item_id: card, start_time: "99:99" }, /00:00 to 23:59/);
    await refused("update_item", { item_id: card, booking: { book_by: "2028-02-30" } }, /date that exists/);
    await refused("update_trip", {}, /Nothing to change/);
    await refused("update_item", { item_id: card }, /Nothing to change/);
    await refused("update_item", { item_id: card, booking: {} }, /Nothing to change/);
    await refused("update_item", { item_id: card, lat: 35.9 }, /lat and lng together/);
    await refused("add_item", { day: 1 }, /title or a place_query/);
    await refused("search_places", { query: "cafe", near_item_id: "nope" }, /No card with id "nope"/);
    expect(await call("search_places", { query: "cafe", near_item_id: card })).toMatchObject({
      isError: true,
      text: expect.stringContaining("needs the trip_id"),
    });
    expect(await ok("get_trip", { trip_id: tripId })).toBe(before);

    // "" still clears what may be cleared.
    await ok("update_item", { trip_id: tripId, item_id: card, start_time: "", booking: { book_by: "" } });
    const saved = JSON.parse(fs.readFileSync(path.join(home, "trips", `${tripId}.json`), "utf8")).items[card];
    expect([saved.startTime, saved.booking.bookBy]).toEqual([undefined, undefined]);
  });

  it("reports invalid requests as tool errors instead of crashing", async () => {
    const missing = await call("get_trip", { trip_id: "does-not-exist" });
    expect(missing.isError).toBe(true);

    const created = await ok("create_trip", { name: "x", destination: "x", start_date: "2026-01-01", days: 1 });
    const tripId = idIn(created, /trip_id ([\w-]+)/);
    const badOrder = await call("reorder_day", { trip_id: tripId, day: 1, item_ids: ["nope"] });
    expect(badOrder).toMatchObject({ isError: true, text: expect.stringMatching(/exactly once/) });

    // The server is still alive.
    expect(await ok("list_trips")).toContain("x");
  });
});
