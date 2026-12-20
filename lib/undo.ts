"use client";

import { create } from "zustand";
import { mergeTrips } from "./merge";
import { useStore } from "./store";
import { touch } from "./tripOps";
import type { Trip } from "./types";

/** One change made on the board, and the trip just before and just after it. */
interface Change {
  tripId: string;
  label: string;
  before: Trip;
  after: Trip;
}

/** How many changes Ctrl+Z can take back, per page. */
const MAX_CHANGES = 30;

interface UndoState {
  changes: Change[];
  /** The latest change, shown with its Undo button until it is dismissed. */
  shown?: Change;
  dismiss: () => void;
}

export const useUndo = create<UndoState>()((set) => ({
  changes: [],
  dismiss: () => set({ shown: undefined }),
}));

/**
 * Makes a change to a trip that can be taken back: `change` runs the store actions, and the trip
 * before and after it is kept. Only what the user does by hand goes through here, not the routes the
 * board computes or what sync brings in.
 */
export function undoable(tripId: string, label: string, change: () => void) {
  const before = useStore.getState().trips[tripId];
  change();
  const after = useStore.getState().trips[tripId];
  if (!before || !after || sameTrip(before, after)) return;
  const entry = { tripId, label, before, after };
  useUndo.setState((s) => ({ changes: [...s.changes, entry].slice(-MAX_CHANGES), shown: entry }));
}

/** The same trip apart from when it was saved: a card dropped back where it was. */
function sameTrip(a: Trip, b: Trip): boolean {
  return a === b || JSON.stringify({ ...a, updatedAt: "" }) === JSON.stringify({ ...b, updatedAt: "" });
}

/**
 * Takes back the latest change (of `tripId`, when given). Whatever else changed in the trip since –
 * routes computed meanwhile, a card Claude added through MCP – stays: the change is reversed as a
 * three-way merge, from how it left the trip back to how it found it.
 */
export function undo(tripId?: string): boolean {
  const { changes } = useUndo.getState();
  const i = tripId ? changes.findLastIndex((c) => c.tripId === tripId) : changes.length - 1;
  if (i < 0) return false;
  const change = changes[i];
  const current = useStore.getState().trips[change.tripId];
  const rest = changes.filter((_, j) => j !== i);
  useUndo.setState({ changes: rest, shown: undefined });
  if (!current) return false;
  useStore.getState().saveTrip(touch(mergeTrips(change.after, change.before, current)));
  return true;
}
