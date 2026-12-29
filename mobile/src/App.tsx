import { errorText } from "@/lib/errorText";
import { App as NativeApp } from "@capacitor/app";
import { useCallback, useEffect, useRef, useState } from "react";
import { demoTrip } from "@/lib/demo";
import { retryLookups } from "@/lib/hooks";
import { importOnPhone, tripFromPc } from "@/lib/roundTrip";
import { useStore } from "@/lib/store";
import type { Trip } from "@/lib/types";
import { useLang, useT } from "@/lib/useLang";
import { removeTripAttachments } from "./attachments";
import { DriveDialog } from "./DriveDialog";
import { loadDrive, useDriveSync } from "./drive";
import { onReminderTap, syncReminders, useRemindersEnabled } from "./notify";
import { sendTrip, shareDownloads } from "./share";
import { tidyMaps } from "./offlineMap";
import { forgetTrip, importFromPc, loadTrips } from "./storage";
import { TripList } from "./TripList";
import { IDEAS_TAB, TripScreen } from "./TripScreen";
import { ShareInDialog } from "./ShareInDialog";
import { onShare, type Shared } from "./shareIn";
import { loadVoucherSync } from "./voucherSync";
import { usePickedPeople } from "@/lib/usePerson";
import { onWidgetTap, syncWidget } from "./widget";

export function App() {
  const t = useT();
  const [loaded, setLoaded] = useState(false);
  const trips = useStore((s) => s.trips);
  const [openId, setOpenId] = useState<string | null>(null);
  /** The day a tapped reminder opens on. */
  const [openDay, setOpenDay] = useState<number>();
  /** Counts the times a trip was opened on a day, as it may be open on another one already. */
  const [visit, setVisit] = useState(0);
  const openAt = useCallback((tripId: string, day: number | undefined) => {
    setOpenDay(day);
    setOpenId(tripId);
    setVisit((n) => n + 1);
  }, []);
  const lang = useLang();
  const reminders = useRemindersEnabled();
  const people = usePickedPeople();
  const [notice, setNotice] = useState<string | null>(null);
  // Re-read on resume so "today" moves on when the app was left open overnight.
  const [now, setNow] = useState(() => new Date());
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    Promise.all([loadTrips(), loadDrive(), loadVoucherSync()]).then(() => setLoaded(true));
  }, []);
  useDriveSync(loaded);
  const [driveOpen, setDriveOpen] = useState(false);

  // A trip deleted here or, synced, on the PC takes its vouchers with it.
  useEffect(
    () =>
      useStore.subscribe((s, prev) => {
        if (s.trips === prev.trips) return;
        for (const id of Object.keys(prev.trips)) if (!s.trips[id]) void removeTripAttachments(id).catch(() => undefined);
      }),
    [],
  );

  // … and its map.
  const tripIds = Object.keys(trips).join("|");
  useEffect(() => {
    if (loaded) void tidyMaps(tripIds.split("|")).catch(() => undefined);
  }, [loaded, tripIds]);

  // The phone's notifications and the home screen widget follow the trips: a change to the plan moves them, a removed trip takes
  // its own. A moment later, not on every key typed into the plan.
  useEffect(() => {
    if (!loaded) return;
    const timer = setTimeout(() => {
      void syncReminders(Object.values(trips), lang, reminders);
      void syncWidget(Object.values(trips), lang);
    }, 1000);
    return () => clearTimeout(timer);
  }, [loaded, trips, lang, reminders, now, people]);
  useEffect(
    () =>
      onReminderTap(openAt),
    [openAt],
  );

  useEffect(() => onWidgetTap(openAt), [openAt]);

  // Shared from Gmail, Maps, the gallery…
  const [shared, setShared] = useState<Shared>();
  useEffect(() => (loaded ? onShare(setShared) : undefined), [loaded]);

  // Android back button: from a trip back to the list, from the list out of the app.
  const openRef = useRef(openId);
  useEffect(() => {
    openRef.current = openId;
  }, [openId]);
  useEffect(() => {
    const back = NativeApp.addListener("backButton", () => {
      // Screens can take the back press first (the full-screen map closes itself).
      if (!window.dispatchEvent(new Event("app-back", { cancelable: true }))) return;
      if (openRef.current) setOpenId(null);
      else void NativeApp.exitApp();
    });
    const resume = NativeApp.addListener("resume", () => {
      setNow(new Date());
      retryLookups();
    });
    window.addEventListener("online", retryLookups);
    return () => {
      void back.then((h) => h.remove());
      void resume.then((h) => h.remove());
      window.removeEventListener("online", retryLookups);
    };
  }, []);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 3500);
    return () => clearTimeout(t);
  }, [notice]);

  useEffect(() => shareDownloads(() => setNotice(t("phone.sendFailed"))), [t]);

  const addTrip = (trip: Trip) => {
    useStore.getState().saveTrip(trip);
    setOpenId(trip.id);
  };
  const send = (trip: Trip) =>
    void sendTrip(trip).catch((err) => {
      console.warn("Could not send the trip:", err);
      setNotice(t("phone.sendFailed"));
    });

  const importFile = async (file: File) => {
    try {
      const json: unknown = JSON.parse(await file.text());
      const fromPc = tripFromPc(json);
      const here = useStore.getState().trips[fromPc.id];
      importFromPc(fromPc, (copies) => importOnPhone(json, here, copies));
      setNotice(t(here ? "phone.updated" : "phone.imported", { name: fromPc.name }));
      setOpenId(fromPc.id);
    } catch (e) {
      setNotice(e instanceof SyntaxError ? t("phone.notJson") : errorText(e as Error));
    }
  };

  const deleteTrip = (id: string) => {
    setOpenId(null);
    forgetTrip(id);
  };

  if (!loaded) return <div className="splash" />;
  const open = openId ? trips[openId] : undefined;

  return (
    <>
      {open ? (
        <TripScreen
          key={`${open.id}|${visit}`}
          trip={open}
          now={now}
          day={openDay}
          onBack={() => {
            setOpenId(null);
            setOpenDay(undefined);
          }}
          onSend={() => send(open)}
          onDeleted={() => deleteTrip(open.id)}
          onCopy={addTrip}
        />
      ) : (
        <TripList
          trips={Object.values(trips)}
          now={now}
          onOpen={setOpenId}
          onImport={() => fileInput.current?.click()}
          onCreate={addTrip}
          onSend={send}
          onDemo={() => addTrip(demoTrip())}
          onDelete={deleteTrip}
          onDrive={() => setDriveOpen(true)}
        />
      )}
      {/* No `accept`: cloud apps often hand over .tripdeck.json files without a JSON type. */}
      <input
        ref={fileInput}
        type="file"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void importFile(file);
        }}
      />
      {driveOpen && <DriveDialog onClose={() => setDriveOpen(false)} />}
      {shared && (
        <ShareInDialog
          shared={shared}
          now={now}
          openTripId={openId ?? undefined}
          onDone={(tripId, day) => {
            setShared(undefined);
            openAt(tripId, day ?? IDEAS_TAB);
            setNotice(t("shareIn.added"));
          }}
          onClose={() => setShared(undefined)}
        />
      )}
      {notice && (
        <div className="toast" role="status">
          {notice}
        </div>
      )}
    </>
  );
}
