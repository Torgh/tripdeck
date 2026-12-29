"use client";

import { create } from "zustand";
import { canSplit } from "./participants";
import type { Trip } from "./types";

/** Whose day is shown, by trip. Kept on this device only: Tomek's phone shows Tomek's day, the trip stays the same. */
const KEY = "tripdeck.person";

function saved(): Record<string, string> {
  try {
    return (JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, string>) ?? {};
  } catch {
    return {};
  }
}

const usePicked = create<{ picked: Record<string, string> }>(() => ({ picked: typeof window === "undefined" ? {} : saved() }));

export function pickPerson(tripId: string, person: string | undefined) {
  const { [tripId]: _before, ...rest } = usePicked.getState().picked;
  const picked = person ? { ...rest, [tripId]: person } : rest;
  usePicked.setState({ picked });
  try {
    localStorage.setItem(KEY, JSON.stringify(picked));
  } catch {
    // private storage unavailable: the choice holds until the page closes
  }
}

/** Everybody's pick, to follow a change of any of them. */
export const usePickedPeople = (): Record<string, string> => usePicked((s) => s.picked);

/** The traveller picked on this device for the trip, outside React. */
export const personOn = (trip: Trip): string | undefined => valid(trip, usePicked.getState().picked[trip.id]);

/** The traveller whose day is shown on days the group splits up; undefined for everybody. */
export function usePerson(trip: Trip | undefined): string | undefined {
  const person = usePicked((s) => (trip ? s.picked[trip.id] : undefined));
  return valid(trip, person);
}

function valid(trip: Trip | undefined, person: string | undefined): string | undefined {
  return trip && person && canSplit(trip) && trip.travellers?.[person] ? person : undefined;
}
