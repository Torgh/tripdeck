import type { ContainerId } from "./types";

/** The dialogs of a trip that a link or a reload opens again: those that hold nothing typed. */
export const LINKED_DIALOGS = ["settings", "todo", "budget", "entry", "emergency", "climate", "journal", "summary", "packing", "outline", "share"] as const;
export type LinkedDialog = (typeof LINKED_DIALOGS)[number];

/** What a trip's page shows, as kept in its address. */
export interface TripViewState {
  /** The days (or Ideas) picked on the board; none: today, or the first day. */
  days: ContainerId[];
  /** The map on a narrow screen, where it takes turns with the board. */
  tab: "board" | "map";
  /** An open dialog, or a card's details. */
  dialog?: { kind: LinkedDialog } | { kind: "item"; itemId: string };
}

const isLinked = (kind: string | null): kind is LinkedDialog => LINKED_DIALOGS.includes(kind as LinkedDialog);

export function readTripUrl(params: Pick<URLSearchParams, "get">): TripViewState {
  const open = params.get("open");
  const card = params.get("card");
  return {
    days: params.get("days")?.split(",").filter(Boolean) ?? [],
    tab: params.get("tab") === "map" ? "map" : "board",
    dialog: card ? { kind: "item", itemId: card } : isLinked(open) ? { kind: open } : undefined,
  };
}

/** The query of a trip's page. Dialogs that cannot be linked to are left out. */
export function tripQuery(tripId: string, view: { days: ContainerId[]; tab: "board" | "map"; dialog?: { kind: string; itemId?: string } | null }): string {
  const params = new URLSearchParams({ id: tripId });
  if (view.days.length) params.set("days", view.days.join(","));
  if (view.tab === "map") params.set("tab", "map");
  const { dialog } = view;
  if (dialog?.kind === "item" && dialog.itemId) params.set("card", dialog.itemId);
  else if (dialog && isLinked(dialog.kind)) params.set("open", dialog.kind);
  return `?${params}`;
}
