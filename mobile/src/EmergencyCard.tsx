import { useEffect, useState, type ReactNode } from "react";
import { EmergencyEdit, type EmergencyPartKey } from "@/components/EmergencyEdit";
import { Icon } from "@/components/Icon";
import { Modal } from "@/components/Modal";
import { countryOnDay, driverAddress, emergencyCountries, hasDives, insured, isChecked, itemCountry, numbersOf, PHONE_NUMBER, stayFor, telHref } from "@/lib/emergency";
import { countryName, flag } from "@/lib/entry";
import { LOCALE } from "@/lib/i18n";
import { navigationUrl, todayIndex } from "@/lib/itinerary";
import type { EmergencyContact, Item, Trip } from "@/lib/types";
import { useLang, useT } from "@/lib/useLang";
import { loadHealth, saveHealth, type Health } from "./health";

/** Whom to call and where to be taken: large, first things first, and all of it on the phone already. */
export function EmergencyCard({ trip, now, onClose }: { trip: Trip; now: Date; onClose: () => void }) {
  const t = useT();
  const lang = useLang();
  const today = todayIndex(trip, now);
  const countries = emergencyCountries(trip);
  const here = today === undefined ? undefined : countryOnDay(trip, today);
  const [picked, setPicked] = useState<string>();
  const code = picked ?? (here && countries.includes(here) ? here : countries[0]);
  const [edit, setEdit] = useState<EmergencyPartKey>();
  const [driver, setDriver] = useState(false);
  const night = stayFor(trip, today);

  if (edit) return <EmergencyEdit trip={trip} part={edit} onClose={() => setEdit(undefined)} />;
  if (driver && night) return <DriverScreen trip={trip} stay={night.stay} onClose={() => setDriver(false)} />;

  const saved = code ? trip.emergency?.countries?.[code] : undefined;
  const [first, ...others] = code ? numbersOf(trip, code) : [];
  const { hotline, chamber } = trip.emergency?.diving ?? {};
  const add = (part: EmergencyPartKey, name: string) => (
    <button className="btn em-add" aria-label={`${t("common.add")}: ${name}`} onClick={() => setEdit(part)}>
      {t("common.add")}
    </button>
  );
  const change = (part: EmergencyPartKey, name: string) => (
    <button className="icon-btn" aria-label={`${t("common.edit")}: ${name}`} onClick={() => setEdit(part)}>
      <Icon name="edit" />
    </button>
  );
  const contact = (c: EmergencyContact, action?: ReactNode) => (
    <Line key={c.name + c.phone} title={c.name} detail={[c.phone, c.address, c.note].filter(Boolean).join(" · ")} phone={c.phone} action={action} />
  );

  return (
    <Modal title={t("emergency.title")} onClose={onClose}>
      <div className="em-card">
        <div className="muted small">{[code && !(countries.length > 1) && countryName(code, lang), t("emergency.offline")].filter(Boolean).join(" · ")}</div>
        {countries.length > 1 && (
          <div className="em-countries" role="group">
            {countries.map((c) => (
              <button key={c} className="btn" aria-pressed={c === code} onClick={() => setPicked(c)}>
                {flag(c)} {countryName(c, lang)}
              </button>
            ))}
          </div>
        )}
        {first ? (
          <div className="em-numbers">
            {[first, ...others].map((n, i) => (
              <a key={n.kind} className={i === 0 ? "first" : undefined} href={telHref(n.phone)}>
                <Icon name="call" size={i === 0 ? 28 : 20} />
                <span>
                  <strong>{n.phone}</strong>
                  <span>{[t(`emergency.kinds.${n.kind}`), n.note].filter(Boolean).join(" · ")}</span>
                </span>
              </a>
            ))}
          </div>
        ) : (
          <div className="issue warn">
            <Icon name="warn" size={14} />
            <span className="grow">{t("emergency.noNumbers")}</span>
            {code && add({ kind: "numbers", code }, t("emergency.numbers", { country: countryName(code, lang) }))}
          </div>
        )}

        {night && (
          <Section title={t(night.tonight ? "emergency.tonight" : "emergency.nextStay")} aside={change({ kind: "stays" }, t("emergency.stays"))}>
            <Line title={night.stay.title} detail={night.stay.location?.address} phone={night.stay.stay?.phone} />
            {driverAddress(night.stay) && (
              <button className="btn primary" onClick={() => setDriver(true)}>
                <Icon name="screen" size={18} /> {t("emergency.showDriver")}
              </button>
            )}
          </Section>
        )}

        {code && !trip.passports?.includes(code) && (
          <Section title={t("emergency.embassyShort")} aside={saved?.embassies?.length ? change({ kind: "embassy", code }, t("emergency.embassyShort")) : undefined}>
            {saved?.embassies?.length ? (
              saved.embassies.map((c) => contact(c))
            ) : (
              <Line title={countryName(code, lang)} detail={t("emergency.nothingYet")} action={add({ kind: "embassy", code }, t("emergency.embassyShort"))} />
            )}
          </Section>
        )}

        <Section title={t("emergency.insurance")} aside={insured(trip).some((p) => p.insurance) ? change({ kind: "insurance" }, t("emergency.insurance")) : undefined}>
          {insured(trip).map((p) => {
            const name = p.name ?? t("emergency.you");
            const i = p.insurance;
            return (
              <Line
                key={p.id}
                title={name}
                detail={[i?.insurer, i?.policy ? t("emergency.policy", { policy: i.policy }) : t("emergency.noPolicy")].filter(Boolean).join(" · ")}
                phone={i?.phone}
                phoneName={i?.insurer ?? t("emergency.insurance")}
                action={i?.policy ? undefined : add({ kind: "insurance" }, `${t("emergency.insurance")}, ${name}`)}
              />
            );
          })}
        </Section>

        {hasDives(trip) && (
          <Section title={t("emergency.diving")}>
            {hotline ? contact(hotline, change({ kind: "hotline" }, t("emergency.hotline"))) : <Line title={t("emergency.hotline")} detail={t("emergency.nothingYet")} action={add({ kind: "hotline" }, t("emergency.hotline"))} />}
            {chamber ? contact(chamber, change({ kind: "chamber" }, t("emergency.chamber"))) : <Line title={t("emergency.chamber")} detail={t("emergency.askCentre")} action={add({ kind: "chamber" }, t("emergency.chamber"))} />}
          </Section>
        )}

        <HealthSection />

        {saved && isChecked(saved) && (
          <p className="muted small em-checked">
            {t("emergency.checkedOn", { date: new Date(saved.checkedAt).toLocaleDateString(LOCALE[lang], { day: "numeric", month: "short", year: "numeric" }) })}
          </p>
        )}
      </div>
    </Modal>
  );
}

function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="em-section">
      <div className="em-head">
        <h3>{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

function Line({ title, detail, phone, phoneName, action }: { title: string; detail?: string; phone?: string; phoneName?: string; action?: ReactNode }) {
  const t = useT();
  const tel = telHref(phone);
  return (
    <div className="em-line">
      <span className="grow">
        <strong>{title}</strong>
        {detail && <span className="muted small">{detail}</span>}
      </span>
      {action}
      {tel && (
        <a className="em-call" href={tel} aria-label={t("emergency.call", { name: phoneName ?? title })}>
          <Icon name="call" size={20} />
        </a>
      )}
    </div>
  );
}

/** The stay's address in the local script, big enough to hand the phone over. */
function DriverScreen({ trip, stay, onClose }: { trip: Trip; stay: Item; onClose: () => void }) {
  const t = useT();
  const countries = emergencyCountries(trip);
  const code = itemCountry(stay) ?? (countries.length === 1 ? countries[0] : undefined);
  const phrase = code ? trip.emergency?.countries?.[code]?.driver : undefined;
  const local = driverAddress(stay)!;
  const nav = navigationUrl(stay, "DRIVE");
  const tel = telHref(stay.stay?.phone);
  return (
    <Modal title={t("emergency.showDriver")} onClose={onClose}>
      <div className="em-driver">
        <div className="em-local" translate="no">
          <p>{phrase?.local ?? "Please take me to this address"}</p>
          <strong>{local.name}</strong>
          {local.address && <p>{local.address}</p>}
        </div>
        <div className="em-means">
          <span className="muted small">{phrase?.meaning || t("emergency.driverMeans")}</span>
          <strong>{stay.title}</strong>
          <div className="em-driver-actions">
            {tel && (
              <a className="btn primary" href={tel}>
                <Icon name="call" size={18} /> {t("emergency.hotel")}
              </a>
            )}
            {nav && (
              <a className="btn" href={nav} target="_blank" rel="noreferrer">
                <Icon name="navigate" size={18} /> {t("phoneDay.navigateShort")}
              </a>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}

/** Typed in here and kept here (health.ts). */
function HealthSection() {
  const t = useT();
  const [health, setHealth] = useState<Health>();
  const [draft, setDraft] = useState<Health>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    loadHealth().then(setHealth, () => setError(t("emergency.healthUnread")));
  // Read once, when the card opens.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!health) {
    return error ? (
      <div className="issue warn" role="alert">
        <Icon name="warn" size={14} /> {error}
      </div>
    ) : null;
  }
  const save = () => {
    const phone = draft?.relativePhone?.trim();
    if (phone && !PHONE_NUMBER.test(phone)) return setError(t("emergency.badPhone"));
    saveHealth(draft!).then(
      () => {
        setHealth(draft);
        setDraft(undefined);
        setError(undefined);
      },
      () => setError(t("emergency.healthFailed")),
    );
  };
  return (
    <section className="em-section">
      <div className="em-head">
        <h3>{t("emergency.health")}</h3>
        <span className="muted small em-lock">
          <Icon name="lock" size={14} /> {t("emergency.onlyHere")}
        </span>
        {!draft && (
          <button className="icon-btn" aria-label={`${t("common.edit")}: ${t("emergency.health")}`} onClick={() => setDraft(health)}>
            <Icon name="edit" />
          </button>
        )}
      </div>
      {draft ? (
        <>
          <label>
            {t("emergency.relative")}: {t("emergency.relativeName").toLocaleLowerCase()}
            <input value={draft.relativeName ?? ""} maxLength={80} onChange={(e) => setDraft({ ...draft, relativeName: e.target.value })} />
          </label>
          <label>
            {t("emergency.phone")}
            <input type="tel" value={draft.relativePhone ?? ""} maxLength={40} onChange={(e) => setDraft({ ...draft, relativePhone: e.target.value })} />
          </label>
          <label>
            {t("emergency.medical")}
            <textarea rows={3} maxLength={1000} value={draft.medical ?? ""} placeholder={t("emergency.medicalHint")} onChange={(e) => setDraft({ ...draft, medical: e.target.value })} />
          </label>
          {error && (
            <span className="error small" role="alert">
              {error}
            </span>
          )}
          <div className="em-driver-actions">
            <button
              className="btn"
              onClick={() => {
                setDraft(undefined);
                setError(undefined);
              }}
            >
              {t("common.cancel")}
            </button>
            <button className="btn primary" onClick={save}>
              {t("common.save")}
            </button>
          </div>
        </>
      ) : (
        <>
          <Line title={t("emergency.relative")} detail={health.relativeName || health.relativePhone || t("emergency.notFilled")} phone={health.relativePhone} />
          <Line title={t("emergency.medical")} detail={health.medical || t("emergency.notFilled")} />
        </>
      )}
    </section>
  );
}
