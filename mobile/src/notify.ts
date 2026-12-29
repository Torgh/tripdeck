import { LocalNotifications } from "@capacitor/local-notifications";
import { useSyncExternalStore } from "react";
import type { Lang } from "@/lib/i18n";
import { reminderNumber, tripReminders, type Reminder } from "@/lib/reminders";
import { computeTripTimeline } from "@/lib/timeline";
import type { Trip } from "@/lib/types";
import { personOn } from "@/lib/usePerson";

/** Android keeps a limited number of alarms per app; the soonest ones are set, the rest when the app opens again. */
const MAX_SCHEDULED = 60;
/** The longest Android holds an inexact alarm back. */
const HELD_BACK_MS = 60 * 60_000;
const ENABLED_KEY = "tripdeck.reminders";

// ---------- The on/off choice, per phone ----------

const listeners = new Set<() => void>();

function readEnabled(): boolean {
  try {
    return localStorage.getItem(ENABLED_KEY) === "on";
  } catch {
    return false;
  }
}

export function setRemindersEnabled(on: boolean) {
  try {
    localStorage.setItem(ENABLED_KEY, on ? "on" : "off");
  } catch {
    // private storage unavailable: the choice holds until the app closes
  }
  listeners.forEach((l) => l());
}

export function useRemindersEnabled(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    readEnabled,
  );
}

// ---------- Scheduling ----------

export type NotifyPermission = "granted" | "denied" | "prompt";

export async function notifyPermission(ask = false): Promise<NotifyPermission> {
  try {
    const current = (await LocalNotifications.checkPermissions()).display;
    if (current === "granted") return "granted";
    if (!ask) return current === "denied" ? "denied" : "prompt";
    return (await LocalNotifications.requestPermissions()).display === "granted" ? "granted" : "denied";
  } catch {
    return "denied";
  }
}

/** Whether alarms to the minute are allowed; they are, unless someone switched them off in Android's settings. */
async function exactAllowed(): Promise<boolean> {
  try {
    return (await LocalNotifications.checkExactNotificationSetting()).exact_alarm === "granted";
  } catch {
    return false;
  }
}

/** Each trip's reminders still to come, soonest first; only the chosen traveller's, where one is picked on this phone. */
export function remindersOf(trip: Trip, lang: Lang, now = new Date()): Reminder[] {
  return tripReminders(trip, computeTripTimeline(trip, lang), lang, now, personOn(trip));
}

/**
 * Sets the phone's notifications to the reminders of every trip: the ones set before are cancelled (the
 * plan may have changed with a newer import), the soonest `MAX_SCHEDULED` set again. With reminders off,
 * it only cancels. Returns how many are set.
 */
export async function syncReminders(trips: Trip[], lang: Lang, enabled: boolean): Promise<number> {
  try {
    const { notifications } = await LocalNotifications.getPending();
    const now = new Date();
    // Android may hold a reminder back while the phone sleeps: one that is due but not shown yet is
    // left alone, or opening the app at that moment would lose it.
    const due = new Set(
      enabled
        ? trips.flatMap((trip) =>
            remindersOf(trip, lang, new Date(now.getTime() - HELD_BACK_MS))
              .filter((r) => r.at <= now)
              .map((r) => reminderNumber(trip.id, r.key)),
          )
        : [],
    );
    const old = notifications.filter((n) => !due.has(n.id));
    if (old.length) await LocalNotifications.cancel({ notifications: old.map((n) => ({ id: n.id })) });
    if (!enabled || (await notifyPermission()) !== "granted") return 0;
    const exact = await exactAllowed();
    const all = trips
      .flatMap((trip) => remindersOf(trip, lang, now).map((r) => ({ trip, r })))
      .sort((a, b) => a.r.at.getTime() - b.r.at.getTime())
      .slice(0, MAX_SCHEDULED);
    if (!all.length) return 0;
    await LocalNotifications.schedule({
      notifications: all.map(({ trip, r }) => ({
        id: reminderNumber(trip.id, r.key),
        title: r.title,
        body: r.body,
        largeBody: r.body,
        // To the minute where Android allows it: an inexact alarm may come an hour late, after the car
        // was due back. Asked only when allowed – otherwise schedule() opens the "Alarms & reminders"
        // settings on each resume, and the app could not be left. allowWhileIdle delivers it while the
        // phone sleeps.
        schedule: { at: r.at, allowWhileIdle: true },
        isExactNotification: exact,
        extra: { tripId: trip.id, dayIndex: r.dayIndex },
      })),
    });
    return all.length;
  } catch (err) {
    console.warn("Could not set the reminders:", err);
    return 0;
  }
}

/** Tapping a reminder opens its trip (on its day). */
export function onReminderTap(open: (tripId: string, dayIndex?: number) => void): () => void {
  const handle = LocalNotifications.addListener("localNotificationActionPerformed", (action) => {
    const extra = action.notification.extra as { tripId?: string; dayIndex?: number } | undefined;
    if (extra?.tripId) open(extra.tripId, extra.dayIndex);
  });
  return () => void handle.then((h) => h.remove());
}
