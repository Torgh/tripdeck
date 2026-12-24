"use client";

import { errorText } from "./errorText";
import type { ErrorCode } from "./server/errors";
import { useEffect, useMemo } from "react";
import { create } from "zustand";
import { ApiError } from "./api";
import type { VoucherInfo } from "./vouchers";

/** The trips' vouchers as the PC's server lists them; the phone keeps its own (mobile/src/attachments.ts). */
const useList = create<{ byTrip: Record<string, VoucherInfo[]> }>(() => ({ byTrip: {} }));
/** Google Drive is asked again when coming back to the page, but not at every glance. */
const FRESH_MS = 60_000;
const listedAt = new Map<string, number>();

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    throw new ApiError(errorText({ code: "offline" }), 0);
  }
  const data = (await res.json().catch(() => ({}))) as T & { error?: string; code?: ErrorCode };
  if (!res.ok) throw new ApiError(errorText({ message: data.error, code: data.code }), res.status);
  return data;
}

async function reload(tripId: string) {
  listedAt.set(tripId, Date.now());
  const { vouchers } = await api<{ vouchers: VoucherInfo[] }>(`/api/vouchers/${tripId}`);
  useList.setState((s) => ({ byTrip: { ...s.byTrip, [tripId]: vouchers } }));
}

export const voucherUrl = (v: VoucherInfo) => `/api/vouchers/${v.tripId}/${v.id}`;

export async function addVoucher(tripId: string, itemId: string, file: File) {
  const query = new URLSearchParams({ item: itemId, name: file.name });
  await api(`/api/vouchers/${tripId}?${query}`, { method: "POST", headers: { "Content-Type": file.type || "application/octet-stream" }, body: file });
  await reload(tripId);
}

export async function deleteVoucher(v: VoucherInfo) {
  await api(voucherUrl(v), { method: "DELETE" });
  await reload(v.tripId);
}

const NONE: VoucherInfo[] = [];

/** The trip's vouchers by card. */
export function useVouchers(tripId: string | undefined): Map<string, VoucherInfo[]> {
  const list = useList((s) => (tripId && s.byTrip[tripId]) || NONE);
  useEffect(() => {
    if (!tripId) return;
    const load = () => {
      if (Date.now() - (listedAt.get(tripId) ?? 0) < FRESH_MS) return;
      // Without the server or Drive the trip itself still works.
      reload(tripId).catch((err) => console.warn("Could not list the vouchers:", err));
    };
    load();
    window.addEventListener("focus", load);
    return () => window.removeEventListener("focus", load);
  }, [tripId]);
  return useMemo(() => {
    const map = new Map<string, VoucherInfo[]>();
    for (const v of list) map.set(v.itemId, [...(map.get(v.itemId) ?? []), v]);
    return map;
  }, [list]);
}
