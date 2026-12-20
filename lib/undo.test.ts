import { beforeEach, describe, expect, it, vi } from "vitest";

// The store persists to localStorage; give Node a simple one before the store is created.
vi.hoisted(() => {
  const data = new Map<string, string>();
  globalThis.localStorage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
    clear: () => data.clear(),
    key: (i: number) => [...data.keys()][i] ?? null,
    get length() {
      return data.size;
    },
  } as Storage;
});

const { createTrip, useStore } = await import("./store");
const { undo, undoable, useUndo } = await import("./undo");
import type { Item } from "./types";

const card = (id: string): Item => ({ id, type: "place", title: id });

let tripId: string;
const trip = () => useStore.getState().trips[tripId];

beforeEach(() => {
  const t = createTrip({ name: "t", destination: "x", startDate: "2026-06-01", days: 2 });
  tripId = t.id;
  useStore.setState({ trips: { [t.id]: t } });
  useUndo.setState({ changes: [], shown: undefined });
  const { addItem } = useStore.getState();
  addItem(tripId, card("a"), t.days[0].id);
  addItem(tripId, card("b"), t.days[0].id);
});

describe("undo", () => {
  it("moves a card back where it was", () => {
    const [d1, d2] = trip().days;
    undoable(tripId, "moved", () => useStore.getState().moveItem(tripId, "a", d2.id));
    expect(trip().days[1].itemIds).toEqual(["a"]);
    expect(useUndo.getState().shown?.label).toBe("moved");
    expect(undo()).toBe(true);
    expect(trip().days.map((d) => d.itemIds)).toEqual([["a", "b"], []]);
    expect(trip().days[0].id).toBe(d1.id);
    expect(useUndo.getState().shown).toBeUndefined();
  });

  it("brings back a deleted card and a deleted day", () => {
    undoable(tripId, "deleted", () => useStore.getState().removeItem(tripId, "b"));
    const day2 = trip().days[1].id;
    undoable(tripId, "day gone", () => useStore.getState().removeDay(tripId, day2));
    expect(trip().days).toHaveLength(1);
    undo();
    expect(trip().days.map((d) => d.id)).toContain(day2);
    undo();
    expect(trip().items.b?.title).toBe("b");
    expect(trip().days[0].itemIds).toEqual(["a", "b"]);
    expect(undo()).toBe(false);
  });

  it("keeps what changed elsewhere since: a card Claude added, a route computed", () => {
    const day2 = trip().days[1].id;
    undoable(tripId, "moved", () => useStore.getState().moveItem(tripId, "a", day2));
    // Meanwhile sync brings in a card added through MCP, and the board stores a leg.
    useStore.getState().addItem(tripId, card("c"), trip().days[0].id);
    useStore.getState().setLeg(tripId, "b>c", { mode: "WALK", manualMin: 5 });
    undo();
    expect(trip().days[0].itemIds).toEqual(["a", "b", "c"]);
    expect(trip().legs["b>c"]).toMatchObject({ mode: "WALK", manualMin: 5 });
  });

  it("forgets a change that changed nothing", () => {
    undoable(tripId, "nothing", () => {});
    // A card dropped back where it was still saves the trip again.
    undoable(tripId, "dropped in place", () => useStore.getState().setContainers(tripId, { [trip().days[0].id]: ["a", "b"] }));
    expect(useUndo.getState().changes).toEqual([]);
  });
});
