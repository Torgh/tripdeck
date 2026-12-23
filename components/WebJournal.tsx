"use client";

import { useMemo } from "react";
import { journalPhotosOf } from "@/lib/journal";
import type { Trip } from "@/lib/types";
import { addVoucher, deleteVoucher, useVouchers, voucherUrl } from "@/lib/useVouchers";
import { JournalDialog, type JournalPhotos } from "./JournalDialog";

/** The journal in the web app, its photos kept by the PC's server. */
export function WebJournal({ trip, day, onClose }: { trip: Trip; day?: number; onClose: () => void }) {
  const vouchers = useVouchers(trip.id);
  const photos = useMemo<JournalPhotos>(
    () => ({
      of: (dayId) => (vouchers.get(journalPhotosOf(dayId)) ?? []).map((v) => ({ id: v.id, name: v.name, url: voucherUrl(v) })),
      async add(dayId, files) {
        for (const file of files) await addVoucher(trip.id, journalPhotosOf(dayId), file);
      },
      async remove(dayId, id) {
        const voucher = vouchers.get(journalPhotosOf(dayId))?.find((v) => v.id === id);
        if (voucher) await deleteVoucher(voucher);
      },
    }),
    [vouchers, trip.id],
  );
  return <JournalDialog trip={trip} day={day} photos={photos} onClose={onClose} />;
}
