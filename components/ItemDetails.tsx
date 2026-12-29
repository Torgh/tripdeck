"use client";

import { useEffect, type ReactNode } from "react";
import { hoursOn, durationOf, endText, type DayTimeline, type Issue } from "@/lib/timeline";
import { navigationUrl, placeUrl, tripDayDate, tripDayTitle } from "@/lib/itinerary";
import { priceText } from "@/lib/money";
import { defaultModeTo, rentalSummary } from "@/lib/rentals";
import { bookingHolder, bookingParts, withSharedBooking } from "@/lib/sharedBooking";
import { formatDecimal, formatDuration, formatHm } from "@/lib/time";
import { diveGas, divePrepUrl, itemIcon, meetingText, type Item, type Trip } from "@/lib/types";
import { telHref } from "@/lib/emergency";
import { participantsOf, whoText } from "@/lib/participants";
import { useLang, useT } from "@/lib/useLang";
import { voucherUrl } from "@/lib/useVouchers";
import type { VoucherInfo } from "@/lib/vouchers";
import { CopyButton } from "./CopyButton";
import { prepChanges, prepLabel } from "@/lib/divePrep";
import { DiveLog, hasDiveLog } from "./DiveLog";
import { PrepFirstNote, PrepOutdated } from "./DivePrep";
import { Icon } from "./Icon";
import { Modal } from "./Modal";
import { StatusChip } from "./StatusChip";

/** Formats every browser shows as a picture; the others (HEIC) and PDFs open in their own tab. */
const SHOWN = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);

const webUrl = (url: string | undefined) => (url && /^https?:\/\//i.test(url) ? url : undefined);

function Facts({ rows }: { rows: [string, ReactNode][] }) {
  const filled = rows.filter(([, value]) => value !== undefined && value !== null && value !== "" && value !== false);
  if (!filled.length) return null;
  return (
    <dl className="item-facts">
      {filled.map(([label, value]) => (
        <div key={label} style={{ display: "contents" }}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="item-view-section">
      <h3>{title}</h3>
      {children}
    </section>
  );
}

function FileTile({ file }: { file: VoucherInfo }) {
  const t = useT();
  return (
    <a className="item-file" href={voucherUrl(file)} target="_blank" rel="noreferrer" title={t("itemView.newTab")}>
      <span className="item-file-pic">
        {SHOWN.has(file.type) ? (
          // eslint-disable-next-line @next/next/no-img-element -- a file of the user's own, served by this app
          <img src={voucherUrl(file)} alt="" loading="lazy" />
        ) : (
          <Icon name={file.type === "application/pdf" ? "file" : "image"} size={44} />
        )}
      </span>
      <span className="item-file-name">
        <strong>{t("itemView.openFile")} ↗</strong> {file.name}
      </span>
    </a>
  );
}

/** Everything on a card in one place, to read: times, booking, files and the whole notes. Editing is a button away. */
export function ItemDetails({
  trip,
  itemId,
  timelines,
  warnings,
  vouchers,
  onEdit,
  onClose,
}: {
  trip: Trip;
  itemId: string;
  timelines: DayTimeline[];
  warnings: Map<string, Issue[]>;
  vouchers: Map<string, VoucherInfo[]>;
  onEdit: () => void;
  onClose: () => void;
}) {
  const item: Item | undefined = trip.items[itemId];
  // Deleted in the editor, by Claude or on another device.
  useEffect(() => {
    if (!item) onClose();
  }, [item, onClose]);
  return item ? (
    <Details trip={trip} item={item} timelines={timelines} warnings={warnings} vouchers={vouchers} onEdit={onEdit} onClose={onClose} />
  ) : null;
}

function Details({
  trip,
  item,
  timelines,
  warnings,
  vouchers,
  onEdit,
  onClose,
}: {
  trip: Trip;
  item: Item;
  timelines: DayTimeline[];
  warnings: Map<string, Issue[]>;
  vouchers: Map<string, VoucherInfo[]>;
  onEdit: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const lang = useLang();
  const dayIndex = trip.days.findIndex((d) => d.itemIds.includes(item.id));
  const entry = timelines[dayIndex]?.entries.find((e) => e.itemId === item.id);
  const issues = [...(entry?.issues ?? []), ...(warnings.get(item.id) ?? [])];
  const holder = bookingHolder(trip, item);
  const parts = bookingParts(trip, item.id);
  const booking = withSharedBooking(trip, item).booking;
  // A shared booking has its confirmation on the card that holds it.
  const files = [...(vouchers.get(item.id) ?? []), ...(holder ? (vouchers.get(holder.id) ?? []) : [])];
  const { transport, stay, rental, dive, tips, place } = item;
  const prep = dive?.prep;
  const prepUrl = prep && divePrepUrl(prep);
  const date = dayIndex >= 0 ? tripDayDate(trip, dayIndex) : undefined;
  const hours = date && hoursOn(place?.openingPeriods, date.getUTCDay());
  const nav = navigationUrl(item, defaultModeTo(trip, item.id));
  const pin = placeUrl(item);
  const website = webUrl(place?.websiteUri);
  const bookingUrl = webUrl(booking?.url);
  const kind = transport?.kind ? t(`transportKind.${transport.kind}`) : t(`cardKind.${item.type}`);
  const payer = booking?.paidBy && trip.travellers?.[booking.paidBy]?.name;
  const end = (label: string | undefined, address: string | undefined) =>
    label || address ? (
      <>
        {label && <strong>{label}</strong>}
        {address && <div className="small muted">{address}</div>}
      </>
    ) : undefined;
  const hasBooking =
    !!holder || parts.length > 0 || Object.entries(booking ?? {}).some(([k, v]) => k !== "sharedByAll" && v !== undefined && v !== "" && v !== false);

  return (
    <Modal
      wide
      title={
        <>
          <span aria-hidden>{itemIcon(item)}</span> {item.title}
        </>
      }
      onClose={onClose}
      footer={
        <>
          {pin && (
            <a className="btn" href={pin} target="_blank" rel="noreferrer" aria-label={t("phoneDay.showOnMap", { title: item.title })}>
              <Icon name="pin" /> {t("editor.place")}
            </a>
          )}
          {nav && (
            <a
              className="btn"
              style={{ marginRight: "auto" }}
              href={nav}
              target="_blank"
              rel="noreferrer"
              aria-label={t("phoneDay.navigate", { title: item.title })}
            >
              <Icon name="navigate" /> {t("phoneDay.navigateShort")}
            </a>
          )}
          <button className="btn primary" onClick={onEdit}>
            <Icon name="edit" /> {t("common.edit")}
          </button>
        </>
      }
    >
      <div className="item-view-sub">
        {entry ? (
          <span className="item-view-time" title={t(entry.fixed ? "board.fixedStart" : "board.estimated")}>
            {!entry.fixed && "~"}
            {formatHm(entry.start)}–{endText(entry)}
          </span>
        ) : (
          item.startTime && <span className="item-view-time">{item.startTime}</span>
        )}
        <span>{dayIndex >= 0 ? tripDayTitle(trip, dayIndex, lang) : t("common.ideas")}</span>
        <span className="muted">{kind}</span>
        {booking?.status && <StatusChip status={booking.status} />}
      </div>

      {issues.map((issue, i) => (
        <div key={i} className={`issue ${issue.level}`}>
          <Icon name={issue.level === "warn" ? "warn" : "info"} size={14} />
          <span>{issue.message}</span>
        </div>
      ))}

      {files.length > 0 && (
        <Section title={t("vouchers.title")}>
          <div className="item-files">
            {files.map((file) => (
              <FileTile key={file.id} file={file} />
            ))}
          </div>
        </Section>
      )}

      {hasBooking && (
        <Section title={t("editor.booking")}>
          <Facts
            rows={[
              [t("sharedBooking.label"), holder && t("sharedBooking.partOf", { title: holder.title })],
              [t("editor.provider"), booking?.provider],
              [
                t("editor.bookingRef"),
                booking?.reference ? (
                  <>
                    <strong>{booking.reference}</strong>
                    <CopyButton text={booking.reference} />
                  </>
                ) : (
                  booking?.noReference && t("editor.noReferencePlaceholder")
                ),
              ],
              [
                t("editor.price"),
                booking?.price && (booking.paid ? t("phoneDay.paid", { price: priceText(booking.price, lang) }) : priceText(booking.price, lang)),
              ],
              [t("itemView.paidBy"), payer],
              [
                t("editor.onSite"),
                booking?.onSite && `${priceText(booking.onSite, lang)}${booking.cash ? ` · ${t("editor.cashOnly")}` : ""}`,
              ],
              [t("editor.bookBy"), booking?.status !== "confirmed" && booking?.bookBy],
              [
                t("editor.link"),
                bookingUrl && (
                  <a href={bookingUrl} target="_blank" rel="noreferrer">
                    {new URL(bookingUrl).hostname} ↗
                  </a>
                ),
              ],
            ]}
          />
          {parts.length > 0 && <div className="small muted">{t("sharedBooking.parts", { titles: parts.map((p) => p.title).join(", ") })}</div>}
        </Section>
      )}

      <Section title={t("itemView.details")}>
        <Facts
          rows={[
            [t("participants.legend"), whoText(trip, participantsOf(trip, item))],
            [t("meeting.title"), meetingText(item)],
            ...(transport
              ? ([
                  [t("editor.number"), transport.number],
                  [t("itemView.from"), end(transport.from, item.location?.address)],
                  [t("itemView.to"), end(transport.to, transport.toLocation?.address)],
                  [t("editor.bagKg"), transport.bagKg && formatDecimal(transport.bagKg, lang)],
                  [t("editor.cabinKg"), transport.cabinKg && formatDecimal(transport.cabinKg, lang)],
                ] as [string, ReactNode][])
              : ([
                  [
                    t(item.type === "rental" ? "editor.pickUpPlace" : "editor.place"),
                    item.location && (item.location.address ?? `${item.location.lat.toFixed(5)}, ${item.location.lng.toFixed(5)}`),
                  ],
                ] as [string, ReactNode][])),
            [t("editor.nights"), stay && Math.max(1, stay.nights)],
            [t("editor.checkIn"), stay?.checkIn],
            [t("editor.checkOut"), stay?.checkOut],
            [t("emergency.phone"), telHref(stay?.phone) ? <a href={telHref(stay?.phone)}>{stay?.phone}</a> : stay?.phone],
            [t("emergency.localAddress"), [stay?.localName, stay?.localAddress].filter(Boolean).join(", ")],
            [t("editor.vehicle"), rental && `${t(`vehicle.${rental.vehicle}`)} · ${rentalSummary(trip, item, dayIndex, lang)}`],
            [t("editor.returnPlace"), rental?.returnPlace],
            [
              t("editor.diveSite"),
              dive &&
                (dive.siteLocation ? (
                  <a href={placeUrl({ location: dive.siteLocation })} target="_blank" rel="noreferrer">
                    {dive.site || dive.siteLocation.address || `${dive.siteLocation.lat.toFixed(5)}, ${dive.siteLocation.lng.toFixed(5)}`} ↗
                  </a>
                ) : (
                  dive.site
                )),
            ],
            [t("editor.diveCentre"), dive?.center],
            [t("editor.dives"), dive?.dives],
            [t("editor.maxDepth"), dive?.maxDepthM],
            [t("editor.gas"), dive && (diveGas(dive) === "air" ? t("editor.air") : diveGas(dive))],
            [t("editor.duration"), !entry && item.durationMin && formatDuration(durationOf(item), lang)],
            [
              t("itemView.hours"),
              hours && (hours === "24h" ? t("itemView.allDay") : hours.length ? hours.join(", ") : t("itemView.closed")),
            ],
            [
              "★",
              place?.rating && `${formatDecimal(place.rating, lang)}${place.userRatingCount ? ` (${place.userRatingCount})` : ""}`,
            ],
            [
              t("phoneDay.website"),
              website && (
                <a href={website} target="_blank" rel="noreferrer">
                  {new URL(website).hostname} ↗
                </a>
              ),
            ],
          ]}
        />
        {place?.editorialSummary && <p className="item-view-notes muted">{place.editorialSummary}</p>}
        {item.aiReason && (
          <div className="small muted">
            <Icon name="spark" size={13} /> {item.aiReason}
          </div>
        )}
      </Section>

      {!!item.tour?.stops.length && (
        <Section title={t("editor.tourStops")}>
          <ol className="order-list">
            {item.tour.stops.map((stop, i) => (
              <li key={i}>{stop.name}</li>
            ))}
          </ol>
        </Section>
      )}

      {item.notes && (
        <Section title={t("editor.notes")}>
          <p className="item-view-notes">{item.notes}</p>
        </Section>
      )}

      {prep && (
        <Section title={t(prepLabel(prep))}>
          {prep.summary && <p className="item-view-notes">{prep.summary}</p>}
          <PrepFirstNote prep={prep} />
          <PrepOutdated changes={prepChanges(trip, item)} />
          {prep.details && (
            <details>
              <summary>{t("editor.prepDetails")}</summary>
              <p className="item-view-notes small">{prep.details}</p>
            </details>
          )}
          {prepUrl && (
            <a href={prepUrl} target="_blank" rel="noopener noreferrer">
              {t("editor.openDiveDeck")} ↗
            </a>
          )}
        </Section>
      )}

      {hasDiveLog(trip, timelines, item) && (
        <Section title={t("diveLog.title")}>
          <DiveLog trip={trip} timelines={timelines} item={item} />
        </Section>
      )}

      {tips && (
        <Section title={t("editor.aiTips")}>
          <div className="tips">
            <p style={{ margin: 0 }}>{tips.summary}</p>
            <div>
              <strong>{t("editor.bestTime")}</strong> {tips.bestTime}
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
          </div>
        </Section>
      )}
    </Modal>
  );
}
