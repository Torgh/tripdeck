import fs from "node:fs";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const home = vi.hoisted(() => {
  const dir = `${process.env.TEMP ?? process.env.TMPDIR ?? "/tmp"}/tripdeck-divedeck-${process.pid}`;
  process.env.TRIPDECK_HOME = dir;
  return dir;
});

import { GET as status } from "@/app/api/divedeck/route";
import { POST as exchange } from "@/app/api/divedeck/[tripId]/route";
import { POST as saveConfig } from "@/app/api/config/route";
import { writeConfig } from "./config";
import { localOrigin } from "./diveDeck";

const req = (url: string, body?: unknown) =>
  new Request(`http://localhost:3000${url}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { host: "localhost:3000", "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const ctx = { params: Promise.resolve({ tripId: "t1" }) };
const post = async (body: object = {}) => {
  const res = await exchange(req("/api/divedeck/t1", body), ctx);
  return [res.status, await res.json()] as const;
};

const theirs = {
  own: false,
  dives: [
    {
      itemId: "d",
      date: "2027-01-26",
      startTime: null,
      facts: { anything: 1 },
      verdict: { status: "ready", summary: "Fine", savedAt: "2027-01-02" },
      check: { status: "check", reasons: ["Too deep."] },
      prep: null,
      siteInfo: { name: "Sail Rock", lat: 9.94, lng: 99.99 },
      logged: [],
      loggedThatDay: [{ id: "x", seq: 9, start: "2027-01-26T09:12:00", site: null, maxDepthM: 28.4, durationMin: 46.7, score: 8, deco: true }],
    },
  ],
  todos: [{ id: "t1", text: "Ask", done: false, by: "diver" }],
};

describe("the connection with DiveDeck", () => {
  const calls: { method: string; path: string; body?: unknown }[] = [];
  let answer: (path: string, method: string) => Response;
  beforeEach(() => {
    fs.mkdirSync(home, { recursive: true });
    calls.length = 0;
    answer = (p) =>
      p === "/api/trips/t1" ? Response.json(theirs) : p === "/api/dives/x" ? Response.json({ profile: [{ tMin: 0, depthM: 0 }, { tMin: 20, depthM: 28.4 }] }) : Response.json({ trips: [] });
    vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
      const url = new URL(input);
      const method = init?.method ?? "GET";
      calls.push({ method, path: url.pathname, body: init?.body && JSON.parse(String(init.body)) });
      return answer(url.pathname, method);
    });
    writeConfig({ diveDeckUrl: "http://localhost:3001" });
  });
  afterEach(() => vi.unstubAllGlobals());
  afterAll(() => fs.rmSync(home, { recursive: true, force: true }));

  it("only ever talks to this computer", async () => {
    expect(localOrigin("http://localhost:3001/trips")).toBe("http://localhost:3001");
    expect(localOrigin("http://127.0.0.1:3001")).toBe("http://127.0.0.1:3001");
    for (const bad of ["http://example.com", "http://192.168.1.5:3001", "http://localhost.example.com", "http://localhost@example.com", "file:///etc", "https://localhost", "nonsense"]) {
      expect(localOrigin(bad), bad).toBeUndefined();
    }
    const res = await saveConfig(req("/api/config", { diveDeckUrl: "http://example.com" }), {});
    expect(res.status).toBe(400);
    // Written into the file by hand it is ignored.
    writeConfig({ diveDeckUrl: "http://example.com" });
    expect((await post())[0]).toBe(409);
    expect(calls).toEqual([]);
  });

  it("is off until switched on", async () => {
    writeConfig({ diveDeckUrl: "" });
    expect(await (await status(req("/api/divedeck"), {})).json()).toEqual({ on: false, answers: false });
    expect((await post())[0]).toBe(409);
    expect(calls).toEqual([]);
  });

  it("reads the trip, with the profiles it does not have yet", async () => {
    const [code, { trip }] = await post();
    expect(code).toBe(200);
    expect(trip.dives).toEqual([
      {
        itemId: "d",
        date: "2027-01-26",
        verdict: theirs.dives[0].verdict,
        check: theirs.dives[0].check,
        at: { lat: 9.94, lng: 99.99 },
        logged: [{ id: "x", start: "09:12", maxDepthM: 28.4, durationMin: 47, deco: true, profile: [[0, 0], [20, 28.4]] }],
      },
    ]);
    calls.length = 0;
    expect((await post({ profiles: ["x"] }))[1].trip.dives[0].logged[0]).not.toHaveProperty("profile");
    expect(calls.map((c) => c.path)).toEqual(["/api/trips/t1"]);
  });

  it("ticks gear off by its name", async () => {
    await post({ packed: [{ name: "Wing", done: true }] });
    expect(calls).toContainEqual({ method: "PUT", path: "/api/trips/t1/packed", body: { key: "set:Wing", done: true } });
  });

  it("reads before it sends, and tells a DiveDeck that cannot take dives", async () => {
    const plan = { name: "Thailand", flights: [], dives: [{ itemId: "d", title: "Sail Rock" }] };
    expect((await post({ plan, ticks: [{ id: "t1", done: true }] }))[1].sent).toBe(true);
    expect(calls.map((c) => `${c.method} ${c.path}`).filter((c) => !c.includes("dives"))).toEqual(["GET /api/trips/t1", "PATCH /api/trips/t1/todos", "PUT /api/trips/t1/plan"]);
    answer = (_p, method) => (method === "PUT" ? new Response("<html>", { status: 404 }) : Response.json({ error: "No saved trip" }, { status: 404 }));
    expect(await post({ plan })).toEqual([200, { trip: null, sent: false }]);
  });

  it("says when DiveDeck does not run, or answers nonsense", async () => {
    answer = () => Response.json({ hello: 1 });
    expect(await post()).toMatchObject([502, { code: "diveDeckOld" }]);
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("fetch failed");
    });
    expect(await post()).toMatchObject([503, { code: "diveDeckOff" }]);
    expect(await (await status(req("/api/divedeck"), {})).json()).toEqual({ on: true, answers: false });
  });
});

