import { useMemo } from "react";
import { JournalDialog, type JournalPhotos } from "@/components/JournalDialog";
import { journalPhotosOf } from "@/lib/journal";
import type { Trip } from "@/lib/types";
import { addAttachment, useAttachments } from "./attachments";
import { urlOfBlob } from "./blobUrl";
import { removeAttachment, syncVouchers } from "./voucherSync";

/** The journal on the phone, its photos in the app's own storage – and on Drive when vouchers are. */
export function PhoneJournal({ trip, day, onClose }: { trip: Trip; day?: number; onClose: () => void }) {
  const { byItem, reload } = useAttachments(trip.id);
  const photos = useMemo<JournalPhotos>(
    () => ({
      of: (dayId) => (byItem.get(journalPhotosOf(dayId)) ?? []).map((a) => ({ id: a.id, name: a.name, url: urlOfBlob(a.pages[0]) })),
      async add(dayId, files) {
        try {
          for (const file of files) await addAttachment(trip.id, journalPhotosOf(dayId), file);
        } finally {
          reload();
          void syncVouchers([trip.id]);
        }
      },
      async remove(dayId, id) {
        const photo = byItem.get(journalPhotosOf(dayId))?.find((a) => a.id === id);
        if (photo) await removeAttachment(photo);
        reload();
      },
    }),
    [byItem, reload, trip.id],
  );
  return <JournalDialog trip={trip} day={day} photos={photos} onClose={onClose} />;
}
