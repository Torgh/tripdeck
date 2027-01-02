import { errorText } from "@/lib/errorText";
import { App as NativeApp } from "@capacitor/app";
import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import { demoTrip } from "@/lib/demo";
import { applyDiveDeck } from "@/lib/diveDeck";
import { retryLookups } from "@/lib/hooks";
import { importOnPhone, tripFromPc } from "@/lib/roundTrip";
import { useStore } from "@/lib/store";
import { touch } from "@/lib/tripOps";
import type { Trip } from "@/lib/types";
import { useLang, useT } from "@/lib/useLang";
import { download } from "@/lib/download";
import { Modal } from "@/components/Modal";
import { removeTripAttachments } from "./attachments";
import { isZip, readBackup, type Backup } from "@/lib/backup";
import { BackupDialog } from "./BackupDialog";
import { DriveDialog } from "./DriveDialog";
import { RestoreDialog } from "./RestoreDialog";
import { SettingsScreen } from "./SettingsScreen";
import { loadDrive, useDriveSync } from "./drive";
import { onReminderTap, syncReminders, useRemindersEnabled } from "./notify";
import { sendDives, sendTrip, shareDownloads } from "./share";
import { tidyMaps } from "./offlineMap";
import { damagedTrips, forgetTrip, importFromPc, loadTrips } from "./storage";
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
  const [settings, setSettings] = useState(false);
  const openAt = useCallback((tripId: string, day: number | undefined) => {
    setSettings(false);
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
  const [backupOpen, setBackupOpen] = useState(false);
  /** A backup that was chosen: what it would bring back is shown first. */
  const [restoring, setRestoring] = useState<{ file: File; backup: Backup }>();
  const [damageSeen, setDamageSeen] = useState(false);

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

  // Android back button: from a trip or the settings back to the list, from the list out of the app.
  const openRef = useRef(false);
  useEffect(() => {
    openRef.current = !!openId || settings;
  }, [openId, settings]);
  useEffect(() => {
    const back = NativeApp.addListener("backButton", () => {
      // Screens can take the back press first (the full-screen map closes itself).
      if (!window.dispatchEvent(new Event("app-back", { cancelable: true }))) return;
      if (openRef.current) {
        setOpenId(null);
        setSettings(false);
      } else void NativeApp.exitApp();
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
  const sendFailed = (err: unknown) => {
    console.warn("Could not send the trip:", err);
    setNotice(t("phone.sendFailed"));
  };
  const send = (trip: Trip) => void sendTrip(trip).catch(sendFailed);

  const importFile = async (file: File) => {
    try {
      if (await isZip(file)) return setRestoring({ file, backup: await readBackup(file) });
      const json: unknown = JSON.parse(await file.text());
      const diveDeck = await import("@/lib/diveDeckFile");
      if (diveDeck.isDiveDeckFile(json)) {
        const theirs = await diveDeck.readDiveDeckFile(json);
        const mine = theirs && useStore.getState().trips[theirs.id];
        if (!mine) return setNotice(t(theirs ? "phone.diveDeckNoTrip" : "error.diveDeckOld", { name: theirs?.name ?? "" }));
        const { trip: next } = applyDiveDeck(mine, theirs.trip);
        if (next !== mine) useStore.getState().saveTrip(touch(next));
        setNotice(t("phone.diveDeckTaken", { name: mine.name }));
        setOpenId(mine.id);
        return;
      }
      const fromPc = tripFromPc(json);
      const here = useStore.getState().trips[fromPc.id];
      importFromPc(fromPc, (copies) => importOnPhone(json, here, copies));
      setNotice(t(here ? "phone.updated" : "phone.imported", { name: fromPc.name }));
      setOpenId(fromPc.id);
    } catch (e) {
      setNotice(e instanceof SyntaxError ? t("phone.notJson") : errorText(e as Error));
    }
  };

  // Shared from Gmail, Maps, the gallery… or, as a JSON file, from DiveDeck or a cloud drive: that one is
  // imported, not put on a card, and asked about first, as any app can send one.
  const [shared, setShared] = useState<Shared>();
  const takeShared = useEffectEvent((what: Shared) => {
    const [file] = what.files;
    if (what.files.length === 1 && (file.type === "application/json" || /\.json$/i.test(file.name))) {
      if (confirm(t("phone.importShared", { name: file.name }))) void importFile(file);
    } else setShared(what);
  });
  useEffect(() => (loaded ? onShare((what) => takeShared(what)) : undefined), [loaded]);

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
          onSendDives={() => void sendDives(open).catch(sendFailed)}
          onDeleted={() => deleteTrip(open.id)}
          onCopy={addTrip}
        />
      ) : settings ? (
        <SettingsScreen onBack={() => setSettings(false)} onRestore={() => fileInput.current?.click()} onDrive={() => setDriveOpen(true)} />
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
          onSettings={() => setSettings(true)}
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
      {damagedTrips && !damageSeen && (
        <Modal
          title={t("phone.damagedTitle")}
          onClose={() => setDamageSeen(true)}
          footer={
            <button className="btn primary" onClick={() => download(new Blob([damagedTrips!], { type: "text/plain" }), "tripdeck-damaged.txt")}>
              {t("phone.damagedSave")}
            </button>
          }
        >
          <p>{t("phone.damagedText")}</p>
        </Modal>
      )}
      {driveOpen && (
        <DriveDialog
          onBackup={
            Object.keys(trips).length
              ? () => {
                  setDriveOpen(false);
                  setBackupOpen(true);
                }
              : undefined
          }
          onClose={() => setDriveOpen(false)}
        />
      )}
      {backupOpen && <BackupDialog onDone={() => setBackupOpen(false)} onClose={() => setBackupOpen(false)} />}
      {restoring && (
        <RestoreDialog
          {...restoring}
          onDone={(n, failed) => {
            setRestoring(undefined);
            setSettings(false);
            setNotice([t("restore.done", { n }), failed ? t("restore.filesFailed", { n: failed }) : ""].join(" ").trim());
          }}
          onClose={() => setRestoring(undefined)}
        />
      )}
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
