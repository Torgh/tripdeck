import { Icon } from "@/components/Icon";
import { useEffect, useMemo, useState } from "react";
import { tripCenter } from "@/components/ItemEditor";
import { Modal, Spinner } from "@/components/Modal";
import { postJSON } from "@/lib/api";
import { PlaceSearch } from "@/components/PlaceSearch";
import { defaultDayIndex, nextTripId, sortTrips, tripDayTitle } from "@/lib/itinerary";
import { journalPhotosOf, withJournalNote } from "@/lib/journal";
import { guessType, itemFieldsFromPlace } from "@/lib/places";
import type { PlaceResult } from "@/lib/server/google";
import { parseSharedText } from "@/lib/shared";
import { useStore } from "@/lib/store";
import { newId } from "@/lib/tripOps";
import { IDEAS, itemIcon, type Item, type Trip } from "@/lib/types";
import { useLang, useT } from "@/lib/useLang";
import { addAttachment, AttachmentError, deleteLocal } from "./attachments";
import { markHintRead } from "./Hint";
import type { Shared } from "./shareIn";
import { syncVouchers, useVoucherSync } from "./voucherSync";

const NEW = "new";
/** The journal of a day, for photos. */
const JOURNAL = "journal";

function fieldsOf(p: PlaceResult): Partial<Item> {
  const type = guessType(p);
  return {
    ...itemFieldsFromPlace(p),
    type,
    ...(type === "stay" ? { stay: { nights: 1 } } : type === "dive" ? { dive: { dives: 2, gas: "air" as const } } : {}),
  };
}

/** What another app shared goes to a card: a ticket to its vouchers, a place or a link to a new one. */
export function ShareInDialog({
  shared,
  now,
  openTripId,
  onDone,
  onClose,
}: {
  shared: Shared;
  now: Date;
  /** The trip on the screen behind: most likely the one it is for. */
  openTripId?: string;
  /** `day`: where the card is; undefined for Ideas. */
  onDone: (tripId: string, day: number | undefined) => void;
  onClose: () => void;
}) {
  const t = useT();
  const trips = useStore((s) => s.trips);
  const sorted = useMemo(() => sortTrips(Object.values(trips), now), [trips, now]);
  const [tripId, setTripId] = useState(() => (openTripId && trips[openTripId] ? openTripId : undefined) ?? nextTripId(sorted, now) ?? sorted[0]?.id);
  const trip = trips[tripId];
  const skipped = shared.skipped > 0 && <div className="issue warn">{t("shareIn.skipped", { n: shared.skipped })}</div>;

  const nothing = !shared.files.length && !shared.text.trim() && !shared.title.trim();
  if (!trip || nothing) {
    return (
      <Modal title={t("shareIn.title")} onClose={onClose}>
        {nothing ? skipped : <p>{t("shareIn.noTrips")}</p>}
      </Modal>
    );
  }
  return (
    <ShareInForm key={tripId} shared={shared} trip={trip} now={now} onDone={onDone} onClose={onClose}>
      {skipped}
      <label>
        {t("shareIn.trip")}
        <select value={tripId} onChange={(e) => setTripId(e.target.value)}>
          {sorted.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
      </label>
    </ShareInForm>
  );
}

function ShareInForm({
  shared,
  trip,
  now,
  onDone,
  onClose,
  children,
}: {
  shared: Shared;
  trip: Trip;
  now: Date;
  onDone: (tripId: string, day: number | undefined) => void;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const t = useT();
  const lang = useLang();
  const said = useMemo(() => parseSharedText(shared.text, shared.title), [shared]);
  const files = shared.files;
  const photos = files.length > 0 && trip.days.length > 0 && files.every((f) => f.type.startsWith("image/"));
  // A ticket usually belongs to a card that is there already, a place to none.
  const [target, setTarget] = useState(files.length ? "" : NEW);
  const [container, setContainer] = useState(() => trip.days[defaultDayIndex(trip, now)]?.id ?? IDEAS);
  const [journalDay, setJournalDay] = useState(() => (trip.days[defaultDayIndex(trip, now)] ?? trip.days[0])?.id ?? "");
  const [draft, setDraft] = useState<Partial<Item>>(() => ({
    title: said.title || files[0]?.name.replace(/\.\w+$/, "") || "",
    location: said.point,
  }));
  // A short link from Maps says exactly which place it is; its name alone could be anywhere.
  const link = files.length || said.point ? undefined : said.mapsLink;
  const [following, setFollowing] = useState(!!link);
  useEffect(() => {
    if (!link) return;
    let live = true;
    postJSON<{ places: PlaceResult[] }>("/api/places/search", { query: link, lang })
      .then(({ places: [place] }) => {
        if (live && place) setDraft((d) => (d.location ? d : { ...d, ...fieldsOf(place), title: d.title || place.name }));
      })
      // Offline or a dead link: the search by name is there.
      .catch(() => undefined)
      .finally(() => live && setFollowing(false));
    return () => {
      live = false;
    };
  }, [link, lang]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const save = async () => {
    setError(undefined);
    const itemId = target === NEW ? newId() : target === JOURNAL ? journalPhotosOf(journalDay) : target;
    const title = draft.title?.trim() || files[0]?.name.replace(/\.\w+$/, "").trim();
    if (target === NEW && !title) {
      setError(t("editor.needsName"));
      return;
    }
    setBusy(true);
    const added: string[] = [];
    try {
      // The files first: when one can't be kept, nothing has changed yet.
      for (const file of files) added.push((await addAttachment(trip.id, itemId, file)).id);
    } catch (err) {
      for (const id of added) await deleteLocal(id);
      setError(t(`attachments.${err instanceof AttachmentError ? err.reason : "unreadable"}`));
      setBusy(false);
      return;
    }
    const { addItem, updateItem, updateTrip, trips } = useStore.getState();
    if (target === NEW) {
      // A place not looked up keeps its link: without it, nothing would say where it is.
      const notes = said.notes || (draft.location ? "" : shared.text.trim());
      addItem(trip.id, { type: "place", ...draft, id: itemId, title: title!, ...(notes ? { notes } : {}) }, container);
    } else if (target === JOURNAL) {
      const now = trips[trip.id];
      const note = [now?.journal?.[journalDay]?.note, shared.text.trim()].filter(Boolean).join("\n\n");
      if (now && shared.text.trim()) updateTrip(trip.id, { journal: withJournalNote(now, journalDay, note) });
    } else if (shared.text.trim()) {
      const before = trips[trip.id]?.items[itemId]?.notes;
      updateItem(trip.id, itemId, { notes: [before, shared.text.trim()].filter(Boolean).join("\n\n") });
    }
    if (files.length) {
      // Whoever has just shared a file needs no tip that one can.
      markHintRead("share");
      // The trip may be open behind this: its 📎 counts are read again.
      useVoucherSync.setState((s) => ({ version: s.version + 1 }));
      void syncVouchers([trip.id]);
    }
    const day = trip.days.findIndex((d) => (target === NEW ? d.id === container : target === JOURNAL ? d.id === journalDay : d.itemIds.includes(target)));
    onDone(trip.id, day < 0 ? undefined : day);
  };

  const cards = (ids: string[]) =>
    ids
      .map((id) => trip.items[id])
      .filter(Boolean)
      .map((item) => (
        <option key={item.id} value={item.id}>
          {itemIcon(item)} {item.title}
        </option>
      ));

  return (
    <Modal
      title={t("shareIn.title")}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            {t("common.cancel")}
          </button>
          <button className="btn primary" disabled={busy || following || !target} onClick={() => void save()}>
            {t(busy ? "attachments.adding" : "shareIn.add")}
          </button>
        </>
      }
    >
      <div className="share-in-what">
        {files.map((f, i) => (
          <div key={i}>
            <Icon name={f.type.startsWith("image/") ? "image" : "file"} size={14} /> {f.name || t("shareIn.file")}
          </div>
        ))}
        {shared.text.trim() && <div className="share-in-text">{shared.text.trim()}</div>}
      </div>
      {children}
      <label>
        {t("shareIn.card")}
        <select value={target} onChange={(e) => setTarget(e.target.value)}>
          <option value="" disabled>
            {t("shareIn.choose")}
          </option>
          {photos && <option value={JOURNAL}>{t("shareIn.journal")}</option>}
          <option value={NEW}>{t("shareIn.newCard")}</option>
          {trip.days.map((d, i) =>
            d.itemIds.length ? (
              <optgroup key={d.id} label={tripDayTitle(trip, i, lang)}>
                {cards(d.itemIds)}
              </optgroup>
            ) : null,
          )}
          {trip.ideas.length > 0 && <optgroup label={t("editor.ideas")}>{cards(trip.ideas)}</optgroup>}
        </select>
      </label>
      {target === JOURNAL && (
        <label>
          {t("shareIn.journalDay")}
          <select value={journalDay} onChange={(e) => setJournalDay(e.target.value)}>
            {trip.days.map((d, i) => (
              <option key={d.id} value={d.id}>
                {tripDayTitle(trip, i, lang)}
              </option>
            ))}
          </select>
        </label>
      )}
      {target === NEW && (
        <>
          <label>
            {t("editor.addTo")}
            <select value={container} onChange={(e) => setContainer(e.target.value)}>
              <option value={IDEAS}>{t("editor.ideas")}</option>
              {trip.days.map((d, i) => (
                <option key={d.id} value={d.id}>
                  {tripDayTitle(trip, i, lang)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t("shareIn.name")}
            <input value={draft.title ?? ""} onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))} />
          </label>
          <fieldset>
            <legend>{t("editor.place")}</legend>
            {draft.location ? (
              <div className="row small">
                <span className="grow">
                  📍 {draft.location.address ?? `${draft.location.lat.toFixed(5)}, ${draft.location.lng.toFixed(5)}`}
                </span>
                <button className="btn small ghost" onClick={() => setDraft(({ title }) => ({ title }))}>
                  {t("editor.clear")}
                </button>
              </div>
            ) : following ? (
              <div className="row small muted" role="status">
                <Spinner /> {t("shareIn.following")}
              </div>
            ) : (
              <PlaceSearch
                initialQuery={files.length ? "" : said.query}
                bias={tripCenter(trip)}
                onPick={(p) => setDraft((d) => ({ ...d, ...fieldsOf(p), title: d.title || p.name }))}
                onCoordinates={(p) => setDraft((d) => ({ ...d, location: p }))}
              />
            )}
          </fieldset>
        </>
      )}
      {error && <div className="issue warn">{error}</div>}
    </Modal>
  );
}
