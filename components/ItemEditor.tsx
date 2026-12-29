"use client";

import { useRef, useState } from "react";
import { Icon } from "@/components/Icon";
import { prepLabel } from "@/lib/divePrep";
import { hasServer, postJSON } from "@/lib/api";
import { tripBias, tripCenter } from "@/lib/geo";
import { endLabel, journeyTitle, retitle } from "@/lib/journey";
import { budgetCurrency, formatMoney, parsePrice, withCurrency } from "@/lib/money";
import { rentalSummary } from "@/lib/rentals";
import { guessType, itemFieldsFromPlace } from "@/lib/places";
import { undoable } from "@/lib/undo";
import { newId, useStore } from "@/lib/store";
import { tripDayDate, tripDayLabel, tripDayTitle } from "@/lib/itinerary";
import { formatDuration, formatHm, isoDate, parseHm } from "@/lib/time";
import { AIRPORT_EXIT_MIN, AIRPORT_MIN, computeDayTimeline, durationOf } from "@/lib/timeline";
import {
  DEFAULT_DURATION_MIN,
  IDEAS,
  ITEM_TYPE_ICON,
  itemIcon,
  BOOKING_STATUSES,
  divePrepUrl,
  type AiTips,
  type Booking,
  type BookingStatus,
  type ContainerId,
  type Gas,
  type Item,
  type ItemType,
  type Meeting,
  RENTAL_VEHICLE_ICON,
  RENTAL_VEHICLES,
  type RentalDetails,
  type RentalVehicle,
  type TourStop,
  type TransportDetails,
  type TransportKind,
  type Trip,
} from "@/lib/types";
import { useDestination } from "@/lib/useDestination";
import { useLang, useT } from "@/lib/useLang";
import type { Lang, T } from "@/lib/i18n";
import type { PlaceResult } from "@/lib/server/google";
import { Modal, Spinner } from "./Modal";
import { PlaceSearch } from "./PlaceSearch";
import { bookingChoices, bookingHolder, bookingParts } from "@/lib/sharedBooking";
import { NewVouchers, Vouchers } from "./Vouchers";
import { participantsOf, splitType, stretchesOf, whoText } from "@/lib/participants";
import { travellersOf } from "@/lib/split";
import { AddPerson, Avatars } from "./People";
import { addVoucher } from "@/lib/useVouchers";

export type EditorTarget =
  | { kind: "new"; container: ContainerId; type?: ItemType }
  | { kind: "edit"; itemId: string; tab?: "details" | "tips" };

const RENTAL_COMPANIES = ["Rentalcars.com", "DiscoverCars", "Sixt", "Hertz", "Avis", "Europcar"];
const PROVIDERS = ["Booking.com", "GetYourGuide", "Viator", "Airbnb", "Klook", "Dive centre"];
const NEW_RENTAL: RentalDetails = { vehicle: "car", days: 1 };
const TRANSPORT_KINDS: TransportKind[] = ["flight", "ferry", "train", "bus", "car_rental", "boat", "other"];

/** "Mon 12 Jan → Thu 15 Jan. " for a stay checked in on day `dayIndex`; empty in Ideas. */
/** Card types you may have to turn up for somewhere else, or earlier. */
const MEETING_TYPES = new Set<Item["type"]>(["activity", "dive", "place", "food", "transport"]);
/** Card types whose booking section starts folded when it is empty. */
const BOOKING_OPTIONAL = new Set<Item["type"]>(["place", "food"]);

function stayRange(trip: Trip, dayIndex: number, nights: number, lang: Lang) {
  if (dayIndex < 0 || !trip.startDate) return "";
  const day = (i: number) => tripDayLabel(trip, i, lang);
  return `${day(dayIndex)} → ${day(dayIndex + nights)}. `;
}

/** "YYYY-MM-DD" of the card's day, for the AI; undefined in Ideas and while the dates are open. */
function dayDateIso(trip: Trip, dayIndex: number): string | undefined {
  const date = dayIndex >= 0 ? tripDayDate(trip, dayIndex) : undefined;
  return date && isoDate(date);
}

export function ItemEditor({
  trip,
  target,
  ai,
  onClose,
  onAddFile = addVoucher,
}: {
  trip: Trip;
  target: EditorTarget;
  ai: boolean;
  onClose: () => void;
  /** Keeps a voucher for a card; the phone app keeps them itself. */
  onAddFile?: (tripId: string, itemId: string, file: File) => Promise<unknown>;
}) {
  const t = useT();
  const lang = useLang();
  const addItem = useStore((s) => s.addItem);
  const updateItem = useStore((s) => s.updateItem);
  const removeItem = useStore((s) => s.removeItem);
  const existing = target.kind === "edit" ? trip.items[target.itemId] : undefined;
  const preset = target.kind === "new" ? target.type : undefined;
  const [draft, setDraft] = useState<Item>(() => {
    if (!existing) {
      return {
        id: newId(),
        type: preset ?? "place",
        title: "",
        stay: preset === "stay" ? { nights: 1 } : undefined,
        rental: preset === "rental" ? NEW_RENTAL : undefined,
      };
    }
    // Older stays kept the check-in as a fixed start time; it is now a stay field.
    if (existing.type === "stay" && existing.startTime && !existing.stay?.checkIn) {
      return { ...existing, startTime: undefined, stay: { nights: 1, ...existing.stay, checkIn: existing.startTime } };
    }
    return existing;
  });
  const [initial] = useState(draft);
  /** Typed into the place search and not picked: the name of a card that has no other. */
  const [typed, setTyped] = useState("");
  /** The same for where a journey ends. */
  const [typedTo, setTypedTo] = useState("");
  const [needsName, setNeedsName] = useState(false);
  const nameField = useRef<HTMLInputElement>(null);
  const destination = useDestination(trip);
  const near = tripBias(trip) ?? destination ?? tripCenter(trip);
  const [container, setContainer] = useState<ContainerId>(target.kind === "new" ? target.container : IDEAS);
  const [tab, setTab] = useState<"details" | "tips">(target.kind === "edit" && ai ? (target.tab ?? "details") : "details");
  const [tipsState, setTipsState] = useState<{ loading: boolean; error?: string }>({ loading: false });

  /** Vouchers picked for a new card, sent once it is saved. */
  const [files, setFiles] = useState<File[]>([]);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string>();

  const unsaved = !!typed || !!typedTo || files.length > 0 || JSON.stringify(draft) !== JSON.stringify(initial);
  const set = (patch: Partial<Item>) => setDraft((d) => ({ ...d, ...patch }));
  // A viewpoint or a meal rarely has a booking: its empty section waits behind a button.
  const [bookingOpen, setBookingOpen] = useState(false);
  const showBooking =
    bookingOpen ||
    !BOOKING_OPTIONAL.has(draft.type) ||
    Object.entries(draft.booking ?? {}).some(([k, v]) => k !== "sharedByAll" && v !== undefined && v !== "" && v !== false);
  const holder = bookingHolder(trip, draft);
  const choices = bookingChoices(trip, draft.id);
  const parts = bookingParts(trip, draft.id);
  const dayIndex = trip.days.findIndex((d) => d.itemIds.includes(draft.id));

  const pickPlace = (p: PlaceResult) =>
    setDraft((d) => {
      const type = d.title || preset || d.type !== "place" ? d.type : guessType(p);
      const transport =
        type === "transport" ? { kind: "flight" as const, ...d.transport, from: endLabel(d.transport?.from, d.location, p) } : d.transport;
      return {
        ...d,
        ...itemFieldsFromPlace(p),
        // A rental is named after the vehicle, not the shop it is picked up from.
        // … and a journey after where it goes, once saved.
        title: type === "transport" ? retitle(d.title, d.transport, transport) : d.title || (type === "rental" ? "" : p.name),
        transport,
        type,
        stay: type === "stay" ? (d.stay ?? { nights: 1 }) : d.stay,
        dive: type === "dive" ? (d.dive ?? { dives: 2, gas: "air" }) : d.dive,
      };
    });

  const changeType = (type: ItemType) =>
    setDraft((d) => ({
      ...d,
      type,
      dive: type === "dive" ? (d.dive ?? { dives: 2, gas: "air" }) : d.dive,
      stay: type === "stay" ? (d.stay ?? { nights: 1 }) : d.stay,
      transport: type === "transport" ? (d.transport ?? { kind: "flight" }) : d.transport,
      rental: type === "rental" ? (d.rental ?? NEW_RENTAL) : d.rental,
    }));
  const setTransport = (patch: Partial<TransportDetails>) =>
    setDraft((d) => {
      const transport = { kind: "other" as const, ...d.transport, ...patch };
      return { ...d, transport, title: retitle(d.title, d.transport, transport) };
    });
  const setRental = (patch: Partial<RentalDetails>) => set({ rental: { ...NEW_RENTAL, ...draft.rental, ...patch } });
  const [meetingOpen, setMeetingOpen] = useState(false);
  const setMeeting = (patch: Partial<Meeting>) => {
    const next = { ...draft.meeting, ...patch };
    set({ meeting: Object.values(next).some(Boolean) ? next : undefined });
    setMeetingOpen(true);
  };
  const stops = draft.tour?.stops ?? [];
  const setStops = (next: TourStop[]) => set({ tour: next.length ? { stops: next } : undefined });
  const moveStop = (from: number, to: number) => {
    const next = [...stops];
    next.splice(to, 0, ...next.splice(from, 1));
    setStops(next);
  };

  const fetchTips = async () => {
    setTipsState({ loading: true });
    try {
      const { tips, place } = await postJSON<{ tips: AiTips; place?: PlaceResult }>("/api/ai/tips", {
        title: draft.title,
        type: draft.type,
        destination: trip.destination,
        date: dayDateIso(trip, dayIndex),
        location: draft.location && { lat: draft.location.lat, lng: draft.location.lng, address: draft.location.address },
        placeId: draft.location?.placeId,
        notes: draft.notes,
        lang,
      });
      const patch = { tips, ...(place ? { place: itemFieldsFromPlace(place).place } : {}) };
      setDraft((d) => ({ ...d, ...patch }));
      // Keep paid-for tips even if the dialog is cancelled.
      if (existing) updateItem(trip.id, existing.id, patch);
      setTipsState({ loading: false });
    } catch (err) {
      setTipsState({ loading: false, error: (err as Error).message });
    }
  };

  const save = async () => {
    if (saving) return;
    const journey = draft.type === "transport" && {
      kind: "other" as const,
      ...draft.transport,
      from: draft.transport?.from?.trim() || typed || undefined,
      to: draft.transport?.to?.trim() || typedTo || undefined,
    };
    const title =
      draft.title.trim() ||
      (draft.type === "rental" && t("editor.rentalTitle", { vehicle: t(`vehicle.${draft.rental?.vehicle ?? "car"}`) })) ||
      (journey && journeyTitle(journey)) ||
      typed;
    if (!title) {
      setNeedsName(true);
      nameField.current?.focus();
      return;
    }
    // "120" alone would never be counted: it is in the budget's currency, as the form says.
    const { booking } = draft;
    const currency = budgetCurrency(trip);
    const item: Item = {
      ...draft,
      title,
      ...(journey && { transport: journey }),
      ...(booking && {
        booking: { ...booking, price: withCurrency(booking.price, currency), onSite: withCurrency(booking.onSite, currency) },
      }),
    };
    // Already there after a try whose files did not all get through.
    if (existing || trip.items[item.id]) undoable(trip.id, t("undo.edited", { title }), () => updateItem(trip.id, item.id, item));
    else addItem(trip.id, item, container);
    if (files.length) {
      setSaving(true);
      setSaveError(undefined);
      let left = files;
      try {
        for (const file of files) {
          await onAddFile(trip.id, item.id, file);
          left = left.filter((f) => f !== file);
        }
      } catch (err) {
        setFiles(left);
        setSaveError((err as Error).message);
        setSaving(false);
        return;
      }
    }
    onClose();
  };

  return (
    <Modal
      title={existing ? `${itemIcon(draft)} ${existing.title}` : t("editor.addTitle")}
      onClose={onClose}
      unsaved={unsaved && !saving}
      footer={
        <>
          {existing && (
            <button
              className="btn danger"
              style={{ marginRight: "auto" }}
              onClick={() => {
                // No "are you sure?": Undo in the note that follows brings the card back.
                undoable(trip.id, t("undo.deleted", { title: existing.title }), () => removeItem(trip.id, existing.id));
                onClose();
              }}
            >
              {t("common.delete")}
            </button>
          )}
          <button className="btn" onClick={onClose}>
            {t("common.cancel")}
          </button>
          <button className="btn primary" disabled={saving} onClick={save}>
            {saving && <Spinner />} {t("common.save")}
          </button>
        </>
      }
    >
      {saveError && <div className="issue warn" role="alert">{t("vouchers.saveFailed", { error: saveError })}</div>}
      {existing && ai && (
        <div className="row">
          <button className={`btn small${tab === "details" ? " primary" : ""}`} onClick={() => setTab("details")}>
            {t("editor.details")}
          </button>
          <button className={`btn small${tab === "tips" ? " primary" : ""}`} onClick={() => setTab("tips")}>
            {t("editor.aiTips")}
          </button>
        </div>
      )}

      {tab === "tips" ? (
        <TipsPanel
          item={draft}
          state={tipsState}
          onFetch={fetchTips}
          onUseDuration={(min) => set({ durationMin: min })}
        />
      ) : (
        <>
          <div className="grid2">
            <label>
              {t("editor.type")}
              <select value={draft.type} onChange={(e) => changeType(e.target.value as ItemType)}>
                {(Object.keys(ITEM_TYPE_ICON) as ItemType[]).map((type) => (
                  <option key={type} value={type}>
                    {ITEM_TYPE_ICON[type]} {t(`itemType.${type}`)}
                  </option>
                ))}
              </select>
            </label>
            {!existing && (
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
            )}
          </div>

          <fieldset>
            <legend>
              {t(draft.type === "transport" ? "editor.departure" : draft.type === "rental" ? "editor.pickUpPlace" : draft.type === "activity" ? "editor.placeOrPickUp" : "editor.place")}
            </legend>
            <PlaceSearch
              bias={draft.location ?? near}
              anywhere={draft.type === "transport"}
              onPick={pickPlace}
              onText={setTyped}
              onCoordinates={(p) => set({ location: { lat: p.lat, lng: p.lng }, place: undefined })}
            />
            {draft.location ? (
              <div className="row small">
                <span className="grow">
                  <Icon name="pin" size={13} /> {draft.location.address ?? `${draft.location.lat.toFixed(5)}, ${draft.location.lng.toFixed(5)}`}
                  {draft.location.elevationM != null && t("editor.asl", { m: Math.round(draft.location.elevationM) })}
                </span>
                {draft.place?.googleMapsUri && (
                  <a href={draft.place.googleMapsUri} target="_blank" rel="noreferrer">
                    Google Maps ↗
                  </a>
                )}
                <button
                  className="btn small ghost"
                  onClick={() => {
                    set({ location: undefined, place: undefined });
                    if (draft.type === "transport") setTransport({ from: undefined });
                  }}
                >
                  {t("editor.clear")}
                </button>
              </div>
            ) : (
              <div className="small muted">
                {typed && draft.type !== "transport" && !draft.title.trim() ? t("editor.typedName", { name: typed }) : t("editor.noLocation")}
              </div>
            )}
            {draft.type === "activity" && <div className="small muted">{t("editor.tourHint")}</div>}
            {draft.type === "transport" && (draft.location || draft.transport?.from !== undefined) && (
              <label>
                {t("editor.nameOnCard")}
                <input value={draft.transport?.from ?? ""} onChange={(e) => setTransport({ from: e.target.value })} />
              </label>
            )}
          </fieldset>

          {draft.type === "transport" && (
            <fieldset>
              <legend>{t("editor.arrival")}</legend>
              <PlaceSearch
                bias={draft.transport?.toLocation ?? near}
                anywhere
                onText={setTypedTo}
                onPick={(p) =>
                  setTransport({
                    to: endLabel(draft.transport?.to, draft.transport?.toLocation, p),
                    toLocation: { lat: p.lat, lng: p.lng, address: p.address, placeId: p.placeId },
                  })
                }
                onCoordinates={(p) => setTransport({ toLocation: { lat: p.lat, lng: p.lng } })}
              />
              {draft.transport?.toLocation ? (
                <div className="row small">
                  <span className="grow">
                    <Icon name="pin" size={13} />{" "}
                    {draft.transport.toLocation.address ??
                      `${draft.transport.toLocation.lat.toFixed(5)}, ${draft.transport.toLocation.lng.toFixed(5)}`}
                  </span>
                  <button className="btn small ghost" onClick={() => setTransport({ toLocation: undefined, to: undefined })}>
                    {t("editor.clear")}
                  </button>
                </div>
              ) : (
                <div className="small muted">{t("editor.arrivalHint")}</div>
              )}
              {(draft.transport?.toLocation || draft.transport?.to !== undefined) && (
                <label>
                  {t("editor.nameOnCard")}
                  <input value={draft.transport?.to ?? ""} onChange={(e) => setTransport({ to: e.target.value })} />
                </label>
              )}
            </fieldset>
          )}

          {draft.type === "activity" && (
            <fieldset>
              <legend>{t("editor.tourStops")}</legend>
              <PlaceSearch
                bias={stops.at(-1)?.location ?? draft.location ?? near}
                placeholder={t("editor.addStop")}
                onPick={(p) =>
                  setStops([...stops, { name: p.name, location: { lat: p.lat, lng: p.lng, address: p.address, placeId: p.placeId } }])
                }
                onCoordinates={(p) =>
                  setStops([...stops, { name: `${p.lat.toFixed(4)}, ${p.lng.toFixed(4)}`, location: { lat: p.lat, lng: p.lng } }])
                }
              />
              {stops.length ? (
                <div className="tour-stops">
                  {stops.map((s, i) => (
                    <div key={i} className="row small">
                      <span className="grow">
                        {i + 1}. <strong>{s.name}</strong>
                        {s.location?.address && <span className="muted"> · {s.location.address}</span>}
                      </span>
                      <button
                        className="icon-btn"
                        aria-label={`${t("editor.moveUp")}: ${s.name}`}
                        title={t("editor.moveUp")}
                        disabled={i === 0}
                        onClick={() => moveStop(i, i - 1)}
                      >
                        <Icon name="up" />
                      </button>
                      <button
                        className="icon-btn"
                        aria-label={`${t("editor.moveDown")}: ${s.name}`}
                        title={t("editor.moveDown")}
                        disabled={i === stops.length - 1}
                        onClick={() => moveStop(i, i + 1)}
                      >
                        <Icon name="chevron" />
                      </button>
                      <button
                        className="icon-btn danger"
                        aria-label={`${t("common.remove")}: ${s.name}`}
                        title={t("common.remove")}
                        onClick={() => setStops(stops.filter((_, k) => k !== i))}
                      >
                        <Icon name="trash" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="small muted">{t("editor.stopsHint")}</div>
              )}
            </fieldset>
          )}

          {draft.type === "rental" && (
            <fieldset>
              <legend>{t("editor.returnPlace")}</legend>
              <PlaceSearch
                bias={draft.rental?.returnLocation ?? draft.location ?? near}
                onPick={(p) =>
                  setRental({
                    returnPlace: p.name,
                    returnLocation: { lat: p.lat, lng: p.lng, address: p.address, placeId: p.placeId },
                  })
                }
                onCoordinates={(p) => setRental({ returnPlace: undefined, returnLocation: { lat: p.lat, lng: p.lng } })}
              />
              {draft.rental?.returnLocation || draft.rental?.returnPlace ? (
                <div className="row small">
                  <span className="grow">
                    <Icon name="pin" size={13} /> {[draft.rental.returnPlace, draft.rental.returnLocation?.address].filter(Boolean).join(", ") ||
                      `${draft.rental.returnLocation!.lat.toFixed(5)}, ${draft.rental.returnLocation!.lng.toFixed(5)}`}
                  </span>
                  <button
                    className="btn small ghost"
                    onClick={() => setRental({ returnPlace: undefined, returnLocation: undefined })}
                  >
                    {t("editor.clear")}
                  </button>
                </div>
              ) : (
                <div className="small muted">{t("editor.samePlace")}</div>
              )}
            </fieldset>
          )}

          <label>
            {t("editor.title")}
            <input
              ref={nameField}
              value={draft.title}
              onChange={(e) => set({ title: e.target.value })}
              placeholder={t("editor.titlePlaceholder")}
              aria-invalid={needsName && !draft.title.trim() && !typed}
            />
            {needsName && !draft.title.trim() && !typed && <span className="error small" role="alert">{t("editor.needsName")}</span>}
          </label>

          {draft.type !== "stay" && <div className="grid2">
            <label>
              {t(draft.type === "rental" ? "editor.pickUpTime" : draft.type === "transport" ? "editor.departs" : "editor.fixedStart")}
              <input
                type="time"
                value={draft.startTime ?? ""}
                onChange={(e) => set({ startTime: e.target.value || undefined, ...(e.target.value ? {} : { startUnsure: undefined }) })}
              />
            </label>
            {draft.type === "transport" && draft.startTime ? (
              <ArrivalField draft={draft} onDuration={(durationMin) => set({ durationMin })} />
            ) : (
              <DurationField draft={draft} onDuration={(durationMin) => set({ durationMin })} />
            )}
          </div>}
          {draft.type !== "stay" && draft.startTime && (
            <label className="check">
              <input type="checkbox" checked={!!draft.startUnsure} onChange={(e) => set({ startUnsure: e.target.checked || undefined })} />
              {t("editor.fixedStartShort")}: {t("editor.startUnsure")}
            </label>
          )}

          {splitType(draft.type) && (
            <WhoField trip={trip} draft={draft} dayId={dayIndex >= 0 ? trip.days[dayIndex].id : container} set={set} />
          )}

          {MEETING_TYPES.has(draft.type) &&
            // At the airport one checks in, there is no guide to meet.
            (draft.transport?.kind !== "flight" || draft.type !== "transport" || !!draft.meeting) &&
            (draft.meeting || meetingOpen ? (
              <fieldset>
                <legend>{t("meeting.legend")}</legend>
                <div className="grid2">
                  <label>
                    {t("meeting.time")}
                    <input type="time" value={draft.meeting?.time ?? ""} onChange={(e) => setMeeting({ time: e.target.value || undefined })} />
                  </label>
                  <label>
                    {t("meeting.place")}
                    <input
                      value={draft.meeting?.place ?? ""}
                      maxLength={120}
                      placeholder={t("meeting.placeHint")}
                      onChange={(e) => setMeeting({ place: e.target.value || undefined })}
                    />
                  </label>
                </div>
                <PlaceSearch
                  bias={draft.meeting?.location ?? draft.location ?? near}
                  onPick={(p) =>
                    setMeeting({
                      place: draft.meeting?.place || p.name,
                      location: { lat: p.lat, lng: p.lng, address: p.address, placeId: p.placeId },
                    })
                  }
                  onCoordinates={(p) => setMeeting({ location: { lat: p.lat, lng: p.lng } })}
                />
                {draft.meeting?.location && (
                  <div className="row small">
                    <span className="grow">
                      <Icon name="pin" size={13} />{" "}
                      {draft.meeting.location.address ??
                        `${draft.meeting.location.lat.toFixed(5)}, ${draft.meeting.location.lng.toFixed(5)}`}
                    </span>
                    <button className="btn small ghost" onClick={() => setMeeting({ location: undefined })}>
                      {t("editor.clear")}
                    </button>
                  </div>
                )}
                <div className="small muted">{t("meeting.hint")}</div>
              </fieldset>
            ) : (
              <button type="button" className="btn small" style={{ justifySelf: "start" }} onClick={() => setMeetingOpen(true)}>
                + {t("meeting.legend")}
              </button>
            ))}

          {draft.type === "dive" && (
            <fieldset>
              <legend>{t("editor.dive")}</legend>
              <div className="grid2">
                <label>
                  {t("editor.diveSite")}
                  <input
                    value={draft.dive?.site ?? ""}
                    onChange={(e) => set({ dive: { ...draft.dive!, site: e.target.value } })}
                  />
                </label>
                <label>
                  {t("editor.diveCentre")}
                  <input
                    value={draft.dive?.center ?? ""}
                    onChange={(e) => set({ dive: { ...draft.dive!, center: e.target.value } })}
                  />
                </label>
                <label>
                  {t("editor.dives")}
                  <input
                    type="number"
                    min={1}
                    max={5}
                    value={draft.dive?.dives ?? 1}
                    onChange={(e) => set({ dive: { ...draft.dive!, dives: Math.max(1, Number(e.target.value)) } })}
                  />
                </label>
                <label>
                  {t("editor.maxDepth")}
                  <input
                    type="number"
                    min={0}
                    max={150}
                    value={draft.dive?.maxDepthM ?? ""}
                    onChange={(e) =>
                      set({ dive: { ...draft.dive!, maxDepthM: e.target.value === "" ? undefined : Number(e.target.value) } })
                    }
                  />
                </label>
                <label>
                  {t("editor.gas")}
                  <select
                    value={draft.dive?.gas ?? "air"}
                    onChange={(e) => set({ dive: { ...draft.dive!, gas: e.target.value as Gas } })}
                  >
                    <option value="air">{t("editor.air")}</option>
                    <option value="nitrox">Nitrox</option>
                    <option value="trimix">Trimix</option>
                  </select>
                </label>
                <label>
                  {t("editor.mix")}
                  <input
                    value={draft.dive?.mix ?? ""}
                    placeholder={draft.dive?.gas === "trimix" ? "Tx 18/45" : draft.dive?.gas === "nitrox" ? "EAN32" : ""}
                    onChange={(e) => set({ dive: { ...draft.dive!, mix: e.target.value || undefined } })}
                  />
                </label>
              </div>
              <div className="field-group">
                <span className="field-label">{t("editor.siteAt")}</span>
                <PlaceSearch
                  bias={draft.dive?.siteLocation ?? draft.location ?? near}
                  onPick={(p) =>
                    set({
                      dive: { ...draft.dive!, site: draft.dive?.site || p.name, siteLocation: { lat: p.lat, lng: p.lng, address: p.address, placeId: p.placeId } },
                    })
                  }
                  onCoordinates={(p) => set({ dive: { ...draft.dive!, siteLocation: { lat: p.lat, lng: p.lng } } })}
                />
                {draft.dive?.siteLocation ? (
                  <div className="row small">
                    <span className="grow">
                      <Icon name="pin" size={13} />{" "}
                      {draft.dive.siteLocation.address ?? `${draft.dive.siteLocation.lat.toFixed(5)}, ${draft.dive.siteLocation.lng.toFixed(5)}`}
                    </span>
                    <button className="btn small ghost" onClick={() => set({ dive: { ...draft.dive!, siteLocation: undefined } })}>
                      {t("editor.clear")}
                    </button>
                  </div>
                ) : (
                  <div className="small muted">{t("editor.siteAtHint")}</div>
                )}
              </div>
              {draft.dive?.prep && (
                <div className={`small prep prep-${draft.dive.prep.status}`}>
                  <Icon name={draft.dive.prep.status === "ready" ? "check" : "warn"} size={14} /> <strong>{t(prepLabel(draft.dive.prep))}:</strong> {draft.dive.prep.summary}{" "}
                  {divePrepUrl(draft.dive.prep) && (
                    <a href={divePrepUrl(draft.dive.prep)} target="_blank" rel="noopener noreferrer">
                      {t("editor.openDiveDeck")}
                    </a>
                  )}{" "}
                  <button type="button" className="linklike" onClick={() => set({ dive: { ...draft.dive!, prep: undefined, prepRemovedAt: new Date().toISOString() } })}>
                    {t("common.remove")}
                  </button>
                  {draft.dive.prep.details && (
                    <details>
                      <summary>{t("editor.prepDetails")}</summary>
                      <p style={{ whiteSpace: "pre-line", margin: "4px 0 0" }}>{draft.dive.prep.details}</p>
                    </details>
                  )}
                </div>
              )}
              <div className="small muted">{t("editor.diveNote")}</div>
            </fieldset>
          )}

          {draft.type === "transport" && (
            <fieldset>
              <legend>{t("editor.transport")}</legend>
              <div className="grid2">
                <label>
                  {t("editor.kind")}
                  <select
                    value={draft.transport?.kind ?? "flight"}
                    onChange={(e) => set({ transport: { ...draft.transport, kind: e.target.value as TransportKind } })}
                  >
                    {TRANSPORT_KINDS.map((k) => (
                      <option key={k} value={k}>
                        {t(`transportKind.${k}`)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {t("editor.number")}
                  <input
                    value={draft.transport?.number ?? ""}
                    onChange={(e) => set({ transport: { kind: "other", ...draft.transport, number: e.target.value } })}
                  />
                </label>
                {(draft.transport?.kind ?? "flight") === "flight" && (
                  <>
                  <label>
                    {t("editor.airportMin")}
                    <input
                      type="number"
                      min={0}
                      max={600}
                      step={15}
                      value={draft.transport?.airportMin ?? ""}
                      placeholder={String(AIRPORT_MIN)}
                      onChange={(e) =>
                        setTransport({ airportMin: e.target.value === "" ? undefined : Math.min(600, Math.max(0, Number(e.target.value))) })
                      }
                    />
                  </label>
                  <label>
                    {t("editor.exitMin")}
                    <input
                      type="number"
                      min={0}
                      max={600}
                      step={15}
                      value={draft.transport?.exitMin ?? ""}
                      placeholder={String(AIRPORT_EXIT_MIN)}
                      onChange={(e) =>
                        setTransport({ exitMin: e.target.value === "" ? undefined : Math.min(600, Math.max(0, Number(e.target.value))) })
                      }
                    />
                  </label>
                  </>
                )}
                {(["bagKg", "cabinKg"] as const).map((key) => (
                  <label key={key}>
                    {t(`editor.${key}`)}
                    <input
                      type="number"
                      min={0}
                      max={200}
                      step={0.5}
                      value={draft.transport?.[key] ?? ""}
                      onChange={(e) => setTransport({ [key]: Number(e.target.value) > 0 ? Math.min(200, Number(e.target.value)) : undefined })}
                    />
                  </label>
                ))}
              </div>
            </fieldset>
          )}

          {draft.type === "rental" && (
            <fieldset>
              <legend>{t("editor.rental")}</legend>
              <div className="grid2">
                <label>
                  {t("editor.vehicle")}
                  <select value={draft.rental?.vehicle ?? "car"} onChange={(e) => setRental({ vehicle: e.target.value as RentalVehicle })}>
                    {RENTAL_VEHICLES.map((v) => (
                      <option key={v} value={v}>
                        {RENTAL_VEHICLE_ICON[v]} {t(`vehicle.${v}`)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {t("editor.days")}
                  <input
                    type="number"
                    min={1}
                    max={90}
                    value={draft.rental?.days ?? 1}
                    onChange={(e) => setRental({ days: Math.max(1, Number(e.target.value)) })}
                  />
                </label>
                <label>
                  {t("editor.returnBy")}
                  <input
                    type="time"
                    value={draft.rental?.returnTime ?? ""}
                    onChange={(e) => setRental({ returnTime: e.target.value || undefined })}
                  />
                </label>
                <label>
                  {t("editor.company")}
                  <input
                    list="rental-companies"
                    value={draft.booking?.provider ?? ""}
                    onChange={(e) => set({ booking: { ...draft.booking, provider: e.target.value || undefined } })}
                  />
                  <datalist id="rental-companies">
                    {RENTAL_COMPANIES.map((p) => (
                      <option key={p} value={p} />
                    ))}
                  </datalist>
                </label>
                <ReferenceField label={t("editor.reference")} booking={draft.booking} onChange={(booking) => set({ booking })} />
                <PriceField booking={draft.booking} currency={budgetCurrency(trip)} onChange={(booking) => set({ booking })} />
                <BookingStatusField booking={draft.booking} onChange={(booking) => set({ booking })} />
              </div>
              <div className="small muted">
                {t("editor.rentalHint", {
                  summary: rentalSummary(trip, draft, dayIndex >= 0 ? dayIndex : trip.days.findIndex((d) => d.id === container), lang),
                })}
              </div>
            </fieldset>
          )}

          {draft.type === "stay" && (
            <fieldset>
              <legend>{t("editor.stay")}</legend>
              <div className="grid3">
                <label>
                  {t("editor.nights")}
                  <input
                    type="number"
                    min={1}
                    max={60}
                    value={draft.stay?.nights ?? 1}
                    onChange={(e) => set({ stay: { ...draft.stay, nights: Math.max(1, Number(e.target.value)) } })}
                  />
                </label>
                <label>
                  {t("editor.checkIn")}
                  <input
                    type="time"
                    value={draft.stay?.checkIn ?? ""}
                    onChange={(e) => set({ stay: { nights: 1, ...draft.stay, checkIn: e.target.value || undefined } })}
                  />
                </label>
                <label>
                  {t("editor.checkOut")}
                  <input
                    type="time"
                    value={draft.stay?.checkOut ?? ""}
                    onChange={(e) => set({ stay: { nights: 1, ...draft.stay, checkOut: e.target.value || undefined } })}
                  />
                </label>
              </div>
              <div className="grid2">
                <label>
                  {t("emergency.phone")}
                  <input
                    type="tel"
                    maxLength={40}
                    value={draft.stay?.phone ?? ""}
                    onChange={(e) => set({ stay: { nights: 1, ...draft.stay, phone: e.target.value || undefined } })}
                  />
                </label>
                <label>
                  {t("emergency.localName")}
                  <input
                    maxLength={160}
                    value={draft.stay?.localName ?? ""}
                    onChange={(e) => set({ stay: { nights: 1, ...draft.stay, localName: e.target.value || undefined } })}
                  />
                </label>
              </div>
              <label>
                {t("emergency.localAddress")}
                <input
                  maxLength={300}
                  value={draft.stay?.localAddress ?? ""}
                  onChange={(e) => set({ stay: { nights: 1, ...draft.stay, localAddress: e.target.value || undefined } })}
                />
              </label>
              <div className="small muted">
                {stayRange(trip, dayIndex >= 0 ? dayIndex : trip.days.findIndex((d) => d.id === container), draft.stay?.nights ?? 1, lang)}
                {t("editor.stayHint")}
              </div>
            </fieldset>
          )}

          {draft.type !== "rental" && !showBooking && (
            <button type="button" className="btn add-booking" onClick={() => setBookingOpen(true)}>
              <Icon name="plus" size={14} />
              {t("editor.addBooking")}
            </button>
          )}
          {draft.type !== "rental" && showBooking && <fieldset>
            <legend>{t("editor.booking")}</legend>
            {(choices.length > 0 || draft.booking?.partOf) && (
              <label>
                {t("sharedBooking.label")}
                <select
                  value={holder?.id ?? ""}
                  onChange={(e) => {
                    const { onSite, cash } = draft.booking ?? {};
                    // Its own number and price would be the same ones twice.
                    set({ booking: { ...(e.target.value ? { partOf: e.target.value } : {}), onSite, cash } });
                  }}
                >
                  <option value="">{t("sharedBooking.own")}</option>
                  {choices.map((i) => (
                    <option key={i.id} value={i.id}>
                      {t("sharedBooking.partOf", { title: i.title })}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {holder && (
              <div className="small muted">
                {[holder.booking?.provider, holder.booking?.reference && `#${holder.booking.reference}`, holder.booking?.price]
                  .filter(Boolean)
                  .join(" · ")}
                <br />
                {t("sharedBooking.hint")}
              </div>
            )}
            {parts.length > 0 && <div className="small muted"><Icon name="link" size={13} /> {t("sharedBooking.parts", { titles: parts.map((i) => i.title).join(", ") })}</div>}
            {!holder && <div className="grid2">
              <label>
                {t("editor.provider")}
                <input
                  list="providers"
                  value={draft.booking?.provider ?? ""}
                  onChange={(e) => set({ booking: { ...draft.booking, provider: e.target.value || undefined } })}
                />
                <datalist id="providers">
                  {PROVIDERS.map((p) => (
                    <option key={p} value={p} />
                  ))}
                </datalist>
              </label>
              <ReferenceField label={t("editor.bookingRef")} booking={draft.booking} onChange={(booking) => set({ booking })} />
              <PriceField booking={draft.booking} currency={budgetCurrency(trip)} onChange={(booking) => set({ booking })} />
              <BookingStatusField booking={draft.booking} onChange={(booking) => set({ booking })} />
              <label>
                {t("editor.link")}
                <input
                  type="url"
                  value={draft.booking?.url ?? ""}
                  onChange={(e) => set({ booking: { ...draft.booking, url: e.target.value || undefined } })}
                />
              </label>
            </div>}
          </fieldset>}

          {/* The phone app keeps a saved card's vouchers behind its own button. */}
          {!existing ? (
            <NewVouchers files={files} onChange={setFiles} />
          ) : (
            hasServer() && <Vouchers tripId={trip.id} itemId={existing.id} />
          )}

          <label>
            {t("editor.notes")}
            <textarea rows={3} value={draft.notes ?? ""} onChange={(e) => set({ notes: e.target.value || undefined })} />
          </label>
        </>
      )}
    </Modal>
  );
}

/** "Lotnisko Chopina (WAW)" is WAW on a card, as on the ticket. */

/** Everybody, or only some of the travellers; then what the others do and where they meet again. */
function WhoField({ trip, draft, dayId, set }: { trip: Trip; draft: Item; dayId: string; set: (patch: Partial<Item>) => void }) {
  const t = useT();
  const updateTrip = useStore((s) => s.updateTrip);
  const people = travellersOf(trip);
  const who = participantsOf(trip, draft);
  const toggle = (id: string) => {
    const next = !who ? [id] : who.includes(id) ? who.filter((p) => p !== id) : [...who, id];
    set({ who: next.length && next.length < people.length ? next : undefined });
  };
  const others = who && people.filter((p) => !who.includes(p.id)).map((p) => p.id);
  return (
    <fieldset>
      <legend>{t("participants.legend")}</legend>
      <div className="who-chips">
        <button type="button" className="all" aria-pressed={!who} onClick={() => set({ who: undefined })}>
          {t("participants.everyone")}
        </button>
        {people.map((p) => (
          <button type="button" key={p.id} disabled={people.length < 2} aria-pressed={!!who?.includes(p.id)} onClick={() => toggle(p.id)}>
            <Avatars trip={trip} who={[p.id]} named />
            {p.name}
          </button>
        ))}
        <AddPerson people={trip.travellers} onAdd={(p) => updateTrip(trip.id, { travellers: { ...trip.travellers, [p.id]: p } })} />
      </div>
      <div className="small muted" aria-live="polite">
        {others ? [t("participants.hintSome", { who: whoText(trip, others) ?? "" }), meetHint(trip, draft, dayId, t)].filter(Boolean).join(" ") : t(people.length > 1 ? "participants.hintAll" : people.length ? "participants.hintOne" : "participants.hintNobody")}
      </div>
      {who && !draft.booking?.partOf && (
        <label className="row">
          <input
            type="checkbox"
            checked={!draft.booking?.sharedByAll}
            onChange={(e) => {
              const { sharedByAll: _all, ...rest } = draft.booking ?? {};
              const booking = e.target.checked ? rest : { ...rest, sharedByAll: true };
              set({ booking: Object.keys(booking).length ? booking : undefined });
            }}
          />
          {t("participants.shareCost")}
        </label>
      )}
    </fieldset>
  );
}

/** The next card of the day that is for everybody. */
function meetHint(trip: Trip, draft: Item, dayId: string, t: T): string | undefined {
  const dayIndex = trip.days.findIndex((d) => d.id === dayId);
  if (dayIndex < 0) return undefined;
  const { itemIds } = trip.days[dayIndex];
  const as = { ...trip, items: { ...trip.items, [draft.id]: draft } };
  const after = itemIds.slice(itemIds.indexOf(draft.id) + 1);
  const next = itemIds.includes(draft.id) ? stretchesOf(as, after).find((s) => s.kind === "together") : undefined;
  if (next?.kind !== "together") return undefined;
  const { entries } = computeDayTimeline(as, dayIndex);
  const entry = entries.find((e) => e.itemId === next.itemIds[0]);
  const own = entries.find((e) => e.itemId === draft.id);
  // A shared card that starts before this one ends is a clash the board warns about, not a meeting.
  if (!entry || !own || entry.start < own.end) return undefined;
  return t("participants.hintMeet", { title: trip.items[entry.itemId].title, time: formatHm(entry.start) });
}

/** The lengths offered; any other comes from the end time or from "Other…". */
const DURATIONS = [15, 30, 45, 60, 90, 120, 150, 180, 240, 300, 360, 480];

/** How long a card takes: picked from the usual lengths, or by when it ends once it has a fixed start. */
function DurationField({ draft, onDuration }: { draft: Item; onDuration: (min: number | undefined) => void }) {
  const t = useT();
  const lang = useLang();
  const [other, setOther] = useState(false);
  const starts = parseHm(draft.startTime);
  const { durationMin } = draft;
  const lengths = durationMin === undefined || DURATIONS.includes(durationMin) ? DURATIONS : [...DURATIONS, durationMin].sort((a, b) => a - b);
  return (
    <div className={starts === undefined ? undefined : "grid2"}>
      <label>
        {t("editor.duration")}
        {other ? (
          <input
            type="number"
            autoFocus
            min={0}
            step={5}
            value={durationMin ?? ""}
            placeholder={t("common.min")}
            aria-label={t("editor.durationMin")}
            onChange={(e) => onDuration(e.target.value === "" ? undefined : Math.max(0, Number(e.target.value)))}
            onBlur={() => setOther(false)}
          />
        ) : (
          <select
            value={durationMin ?? ""}
            onChange={(e) => (e.target.value === "other" ? setOther(true) : onDuration(e.target.value === "" ? undefined : Number(e.target.value)))}
          >
            <option value="">{t("editor.durationDefault", { duration: formatDuration(DEFAULT_DURATION_MIN[draft.type], lang) })}</option>
            {lengths.map((min) => (
              <option key={min} value={min}>
                {formatDuration(min, lang)}
              </option>
            ))}
            <option value="other">{t("editor.durationOther")}</option>
          </select>
        )}
      </label>
      {starts !== undefined && (
        <label>
          {t("editor.ends")}
          <input
            type="time"
            value={formatHm((starts + durationOf(draft)) % 1440)}
            onChange={(e) => {
              const at = parseHm(e.target.value);
              // Earlier than the start on the clock means it ends after midnight.
              onDuration(at === undefined ? undefined : at - starts + (at < starts ? 1440 : 0));
            }}
          />
        </label>
      )}
    </div>
  );
}

/**
 * The local arrival time as printed on the ticket. It sets the card's length (local clock, departure to
 * arrival); with both time zones known the board works out the clock change and the real journey time.
 */
function ArrivalField({ draft, onDuration }: { draft: Item; onDuration: (min: number | undefined) => void }) {
  const t = useT();
  const leaves = parseHm(draft.startTime);
  if (leaves === undefined) return null;
  const known = draft.durationMin !== undefined;
  const arrives = leaves + durationOf(draft);
  const nextDay = known && arrives >= 1440;
  return (
    <div className="grid2">
      <label>
        {t("editor.arrives")}
        <input
          type="time"
          value={known ? formatHm(arrives % 1440) : ""}
          onChange={(e) => {
            const at = parseHm(e.target.value);
            if (at === undefined) return onDuration(undefined);
            // Earlier than departure on the clock means it lands the next day.
            onDuration(at - leaves + (nextDay || at < leaves ? 1440 : 0));
          }}
        />
      </label>
      <label className="row">
        <input
          type="checkbox"
          checked={nextDay}
          disabled={!known}
          onChange={(e) => onDuration(Math.max(0, arrives % 1440 - leaves + (e.target.checked ? 1440 : 0)))}
        />
        {t("editor.nextDay")}
      </label>
    </div>
  );
}

/**
 * The booking number, or – when the confirmation has none (an operator that confirms by WhatsApp) –
 * a tick that says so, so To sort out stops asking for it.
 */
function ReferenceField({ label, booking, onChange }: { label: string; booking?: Booking; onChange: (booking: Booking) => void }) {
  const t = useT();
  return (
    <div style={{ display: "grid", alignContent: "start", gap: 4 }}>
      <label>
        {label}
        <input
          value={booking?.reference ?? ""}
          placeholder={booking?.noReference ? t("editor.noReferencePlaceholder") : undefined}
          onChange={(e) => onChange({ ...booking, reference: e.target.value || undefined })}
        />
      </label>
      {!booking?.reference?.trim() && (
        <label className="row small" style={{ gap: 4 }}>
          <input
            type="checkbox"
            style={{ width: "auto" }}
            checked={!!booking?.noReference}
            onChange={(e) => onChange({ ...booking, noReference: e.target.checked || undefined })}
          />
          {t("editor.noReference")}
        </label>
      )}
    </div>
  );
}

/** The price as written, how the budget reads it, and whether it is paid. */
function PriceField({
  booking,
  currency,
  onChange,
}: {
  booking?: Booking;
  /** The trip's budget currency: the examples are written in it. */
  currency: string;
  onChange: (booking: Booking) => void;
}) {
  const t = useT();
  const lang = useLang();
  const example = { price: formatMoney(120, currency, lang), onSite: formatMoney(10, currency, lang) };
  const price = parsePrice(booking?.price);
  const onSite = parsePrice(booking?.onSite);
  const hint = !booking?.price
    ? t("editor.priceHint", { example: example.price })
    : !price
      ? t("editor.noAmount")
      : price.currency
        ? t("editor.budget", { amount: formatMoney(price.amount, price.currency, lang) })
        : price.amount
          ? t("editor.addCurrency", { amount: formatMoney(price.amount, currency, lang) })
          : t("editor.free");
  // Two cells of the editor's grid: the price, and what is still paid at the place.
  return (
    <>
      <div style={{ display: "grid", alignContent: "start", gap: 4 }}>
        <label>
          {t("editor.price")}
          <input
            value={booking?.price ?? ""}
            placeholder={t("editor.example", { example: example.price })}
            onChange={(e) => onChange({ ...booking, price: e.target.value || undefined })}
          />
        </label>
        <div className="row small">
          <span className="grow muted">
            {hint}
          </span>
          <label className="row" style={{ gap: 4 }}>
            <input
              type="checkbox"
              style={{ width: "auto" }}
              checked={!!booking?.paid}
              onChange={(e) => onChange({ ...booking, paid: e.target.checked || undefined })}
            />
            {t("editor.paid")}
          </label>
        </div>
      </div>
      <div style={{ display: "grid", alignContent: "start", gap: 4 }}>
        <label>
          {t("editor.onSite")}
          <input
            value={booking?.onSite ?? ""}
            placeholder={t("editor.example", { example: example.onSite })}
            onChange={(e) => onChange({ ...booking, onSite: e.target.value || undefined })}
          />
        </label>
        <div className="row small">
          <span className="grow muted">
            {!booking?.onSite
              ? t("editor.onSiteHint")
              : onSite?.currency
                ? t("editor.budget", { amount: formatMoney(onSite.amount, onSite.currency, lang) })
                : onSite?.amount
                  ? t("editor.addCurrency", { amount: formatMoney(onSite.amount, currency, lang) })
                  : t("editor.noAmount")}
          </span>
          <label className="row" style={{ gap: 4 }}>
            <input
              type="checkbox"
              style={{ width: "auto" }}
              checked={!!booking?.cash}
              onChange={(e) => onChange({ ...booking, cash: e.target.checked || undefined })}
            />
            {t("editor.cashOnly")}
          </label>
        </div>
      </div>
    </>
  );
}

/**
 * Confirmed, waiting for confirmation, or still to book – the last two show up in the trip's to-do
 * list, by their book-by date when they have one.
 */
function BookingStatusField({ booking, onChange }: { booking?: Booking; onChange: (booking: Booking) => void }) {
  const t = useT();
  const status = booking?.status;
  return (
    <>
      <label>
        {t("editor.status")}
        <select
          value={status ?? ""}
          onChange={(e) => onChange({ ...booking, status: (e.target.value || undefined) as BookingStatus | undefined })}
        >
          <option value="">{t("editor.notSet")}</option>
          {BOOKING_STATUSES.map((s) => (
            <option key={s} value={s}>
              {t(`bookingStatus.${s}`)}
            </option>
          ))}
        </select>
      </label>
      {(status === "todo" || status === "pending" || booking?.bookBy) && (
        <label title={t("editor.bookByHint")}>
          {t("editor.bookBy")}
          <input
            type="date"
            value={booking?.bookBy ?? ""}
            onChange={(e) => onChange({ ...booking, bookBy: e.target.value || undefined })}
          />
        </label>
      )}
    </>
  );
}

function TipsPanel({
  item,
  state,
  onFetch,
  onUseDuration,
}: {
  item: Item;
  state: { loading: boolean; error?: string };
  onFetch: () => void;
  onUseDuration: (min: number) => void;
}) {
  const t = useT();
  const lang = useLang();
  const tips = item.tips;
  return (
    <div className="stack">
      <div className="row">
        <span className="grow muted small">{t("editor.tipsIntro")}</span>
        <button className="btn ai" onClick={onFetch} disabled={state.loading || !item.title.trim()}>
          {state.loading ? <Spinner /> : <Icon name="spark" />} {t(tips ? "editor.refreshTips" : "editor.getTips")}
        </button>
      </div>
      {state.error && <div className="error" role="alert">{state.error}</div>}
      {tips && (
        <div className="tips">
          <p style={{ margin: 0 }}>{tips.summary}</p>
          <div>
            <strong>{t("editor.bestTime")}</strong> {tips.bestTime}
          </div>
          <div className="row">
            <span>
              <strong>{t("editor.planFor")}</strong> {formatDuration(tips.suggestedDurationMin, lang)}
            </span>
            {tips.suggestedDurationMin !== durationOf(item) && (
              <button className="btn small" onClick={() => onUseDuration(tips.suggestedDurationMin)}>
                {t("editor.useDuration")}
              </button>
            )}
          </div>
          {tips.tickets && (
            <div>
              <strong>{t("editor.tickets")}</strong> {tips.tickets}
            </div>
          )}
          {tips.parking && (
            <div>
              <strong>{t("editor.gettingThere")}</strong> {tips.parking}
            </div>
          )}
          <ul>
            {tips.tips.map((tip, i) => (
              <li key={i}>{tip}</li>
            ))}
          </ul>
          <div className="small muted">{t("editor.aiNote")}</div>
        </div>
      )}
    </div>
  );
}
