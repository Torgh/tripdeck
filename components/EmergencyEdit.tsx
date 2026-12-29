"use client";

import { useState } from "react";
import { insured, PHONE_NUMBER, staysOf } from "@/lib/emergency";
import { countryName, flag } from "@/lib/entry";
import { useStore } from "@/lib/store";
import { EMERGENCY_KINDS, type EmergencyContact, type EmergencyCountry, type EmergencyKind, type Insurance, type StayDetails, type Trip, type TripEmergency } from "@/lib/types";
import { undoable } from "@/lib/undo";
import { useLang, useT } from "@/lib/useLang";
import { Modal } from "./Modal";

/** The part of the emergency card being typed in. */
export type EmergencyPartKey = { kind: "numbers" | "embassy"; code: string } | { kind: "stays" | "insurance" | "hotline" | "chamber" };

const isPhone = (phone: string | undefined) => !phone?.trim() || PHONE_NUMBER.test(phone.trim());
const clean = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).flatMap(([k, v]) => (typeof v === "string" ? (v.trim() ? [[k, v.trim()]] : []) : v === undefined ? [] : [[k, v]]))) as T;

/** Types in one part of the emergency card, on the computer or the phone. */
export function EmergencyEdit({ trip, part, onClose }: { trip: Trip; part: EmergencyPartKey; onClose: () => void }) {
  const t = useT();
  const lang = useLang();
  const { updateTrip, updateItem } = useStore.getState();
  const saved = trip.emergency;
  const country: EmergencyCountry | undefined = "code" in part ? saved?.countries?.[part.code] : undefined;
  const [initial] = useState(() => ({
    phones: Object.fromEntries((country?.numbers ?? []).map((n) => [n.kind, n.phone])) as Partial<Record<EmergencyKind, string>>,
    driver: { local: country?.driver?.local ?? "", meaning: country?.driver?.meaning ?? "" },
    contacts: (part.kind === "embassy" ? country?.embassies : part.kind === "hotline" || part.kind === "chamber" ? [saved?.diving?.[part.kind]].filter((c) => !!c) : undefined) ?? [],
    insurance: Object.fromEntries(insured(trip).map((p) => [p.id, p.insurance ?? {}])) as Record<string, Insurance>,
    stays: Object.fromEntries(staysOf(trip).map((s) => [s.id, s.stay ?? { nights: 1 }])) as Record<string, StayDetails>,
  }));
  const [draft, setDraft] = useState(initial);
  const [tried, setTried] = useState(false);
  const contacts: Partial<EmergencyContact>[] = draft.contacts.length ? draft.contacts : [{}];

  const title =
    part.kind === "numbers" || part.kind === "embassy"
      ? `${flag(part.code)} ${t(`emergency.${part.kind}`, { country: countryName(part.code, lang) })}`
      : t(`emergency.${part.kind}`);

  const phones = [
    ...Object.values(draft.phones),
    ...draft.contacts.map((c) => c.phone),
    ...Object.values(draft.insurance).map((i) => i.phone),
    ...(part.kind === "stays" ? Object.values(draft.stays).map((s) => s.phone) : []),
  ];

  const save = () => {
    // A number that cannot be dialled is worse than none.
    if (!phones.every(isPhone) || draft.contacts.some((c) => !c.phone?.trim() && (c.name?.trim() || c.address?.trim()))) return setTried(true);
    undoable(trip.id, t("undo.edited", { title: t("emergency.title") }), () => {
      if (part.kind === "stays") {
        for (const [id, stay] of Object.entries(draft.stays)) if (stay !== initial.stays[id]) updateItem(trip.id, id, { stay: clean(stay) });
        return;
      }
      const emergency: TripEmergency = { ...saved };
      const typed = draft.contacts.flatMap((c, i) =>
        !c.phone?.trim() ? [] : [c === initial.contacts[i] ? c : { ...clean(c), name: c.name?.trim() || title.replace(/^\P{L}+/u, ""), phone: c.phone.trim(), typed: true }],
      );
      if (part.kind === "numbers" || part.kind === "embassy") {
        const numbers = EMERGENCY_KINDS.flatMap((kind) => {
          const phone = draft.phones[kind]?.trim();
          const before = country?.numbers.find((n) => n.kind === kind);
          return phone ? [before?.phone === phone ? before : { kind, phone }] : [];
        });
        // Changed by hand: the sources no longer stand for them.
        const same = JSON.stringify(numbers.map((n) => [n.kind, n.phone]).sort()) === JSON.stringify((country?.numbers ?? []).map((n) => [n.kind, n.phone]).sort());
        const { driver } = draft;
        emergency.countries = {
          ...saved?.countries,
          [part.code]: {
            code: part.code,
            numbers,
            embassies: part.kind === "embassy" ? typed : country?.embassies,
            driver: driver.local.trim() ? { local: driver.local.trim(), meaning: driver.meaning.trim() } : undefined,
            sources: same ? (country?.sources ?? []) : [],
            checkedAt: same && country ? country.checkedAt : new Date().toISOString(),
          },
        };
      } else if (part.kind === "insurance") {
        const entries = Object.entries(draft.insurance).map(([id, i]) => [id, clean(i)] as const);
        emergency.insurance = Object.fromEntries(entries.filter(([, i]) => Object.keys(i).length));
      } else {
        emergency.diving = { ...saved?.diving, [part.kind]: typed[0] };
      }
      updateTrip(trip.id, { emergency });
    });
    onClose();
  };

  const phone = (value: string | undefined, onChange: (v: string) => void, label: string, required = false) => {
    const wrong = tried && (!isPhone(value) || (required && !value?.trim()));
    return (
      <label>
        {label}
        <input type="tel" maxLength={40} value={value ?? ""} aria-invalid={wrong || undefined} onChange={(e) => onChange(e.target.value)} />
        {wrong && (
          <span className="error small" role="alert">
            {t("emergency.badPhone")}
          </span>
        )}
      </label>
    );
  };
  const text = (value: string | undefined, onChange: (v: string) => void, label: string, placeholder?: string) => (
    <label>
      {label}
      <input maxLength={300} value={value ?? ""} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
  const setContact = (i: number, patch: Partial<EmergencyContact>) =>
    setDraft((d) => {
      const list = d.contacts.length ? [...d.contacts] : [{ name: "", phone: "" }];
      list[i] = { ...list[i], ...patch };
      return { ...d, contacts: list };
    });

  return (
    <Modal
      title={title}
      onClose={onClose}
      unsaved={JSON.stringify(draft) !== JSON.stringify(initial)}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            {t("common.cancel")}
          </button>
          <button className="btn primary" onClick={save}>
            {t("common.save")}
          </button>
        </>
      }
    >
      {part.kind === "numbers" && (
        <>
          <div className="grid2">
            {EMERGENCY_KINDS.map((kind) => (
              <div key={kind}>{phone(draft.phones[kind], (v) => setDraft((d) => ({ ...d, phones: { ...d.phones, [kind]: v } })), t(`emergency.kinds.${kind}`))}</div>
            ))}
          </div>
          {text(draft.driver.local, (local) => setDraft((d) => ({ ...d, driver: { ...d.driver, local } })), t("emergency.driverLocal"))}
          {text(draft.driver.meaning, (meaning) => setDraft((d) => ({ ...d, driver: { ...d.driver, meaning } })), t("emergency.driverMeaning"), t("emergency.driverMeans"))}
        </>
      )}
      {(part.kind === "embassy" || part.kind === "hotline" || part.kind === "chamber") &&
        contacts.map((c, i) => (
          <fieldset key={i}>
            <div className="grid2">
              {text(c.name, (name) => setContact(i, { name }), t("emergency.name"))}
              {phone(c.phone, (v) => setContact(i, { phone: v }), t("emergency.phone"), !!(c.name?.trim() || c.address?.trim()))}
            </div>
            {text(c.address, (address) => setContact(i, { address }), t("emergency.address"))}
            {text(c.note, (note) => setContact(i, { note }), t("emergency.note"))}
          </fieldset>
        ))}
      {part.kind === "insurance" &&
        insured(trip).map((p) => {
          const set = (patch: Partial<Insurance>) => setDraft((d) => ({ ...d, insurance: { ...d.insurance, [p.id]: { ...d.insurance[p.id], ...patch } } }));
          const i = draft.insurance[p.id] ?? {};
          return (
            <fieldset key={p.id}>
              {p.name && <legend>{p.name}</legend>}
              <div className="grid2">
                {text(i.insurer, (insurer) => set({ insurer }), t("emergency.insurer"))}
                {text(i.policy, (policy) => set({ policy }), t("emergency.policyNumber"))}
              </div>
              {phone(i.phone, (v) => set({ phone: v }), t("emergency.assistance"))}
            </fieldset>
          );
        })}
      {part.kind === "stays" &&
        staysOf(trip).map((item) => {
          const set = (patch: Partial<StayDetails>) => setDraft((d) => ({ ...d, stays: { ...d.stays, [item.id]: { ...d.stays[item.id], ...patch } } }));
          const s = draft.stays[item.id] ?? { nights: 1 };
          return (
            <fieldset key={item.id}>
              <legend>{item.title}</legend>
              {item.location?.address && <div className="small muted">{item.location.address}</div>}
              <div className="grid2">
                {phone(s.phone, (v) => set({ phone: v }), t("emergency.phone"))}
                {text(s.localName, (localName) => set({ localName }), t("emergency.localName"))}
              </div>
              {text(s.localAddress, (localAddress) => set({ localAddress }), t("emergency.localAddress"))}
            </fieldset>
          );
        })}
      {part.kind !== "stays" && part.kind !== "insurance" && <div className="small muted">{t("emergency.editHint")}</div>}
    </Modal>
  );
}

