"use client";

import { useState, type ReactNode } from "react";
import { spareTimes, type SpareTime } from "@/lib/ideaFit";
import { dayFor, stretchesOf, travellerSlot, waysOf, whoText, type Lane, type Way } from "@/lib/participants";
import { isTravellerUsed, travellerNamed, travellersOf } from "@/lib/split";
import { newId, useStore } from "@/lib/store";
import { formatDuration, formatHm } from "@/lib/time";
import { dueAt, endText, type DayTimeline, type TimelineEntry } from "@/lib/timeline";
import { itemIcon, type Traveller, type Trip } from "@/lib/types";
import { undoable } from "@/lib/undo";
import { useLang, useT } from "@/lib/useLang";
import { pickPerson } from "@/lib/usePerson";
import { Icon } from "./Icon";

/** First letters in each one's colour; the name is for screen readers and on hover. */
export function Avatars({ trip, who, named }: { trip: Pick<Trip, "travellers">; who: string[]; /** Their names stand next to it. */ named?: boolean }) {
  return (
    <span className="avatars" aria-hidden={named || undefined}>
      {who.map((id) => {
        const name = trip.travellers?.[id]?.name ?? "?";
        return (
          <span key={id} className={`avatar person-${travellerSlot(trip, id)}`} title={named ? undefined : name} role={named ? undefined : "img"} aria-label={named ? undefined : name}>
            {[...name][0]?.toLocaleUpperCase()}
          </span>
        );
      })}
    </span>
  );
}

/** Whose day is shown: everybody's, or one traveller's. */
export function PersonSwitch({ trip, person }: { trip: Trip; person?: string }) {
  const t = useT();
  return (
    <div className="person-switch" role="group" aria-label={t("participants.show")}>
      <button aria-pressed={!person} onClick={() => pickPerson(trip.id, undefined)}>
        {t("participants.everyone")}
      </button>
      {travellersOf(trip).map((p) => (
        <button key={p.id} aria-pressed={person === p.id} onClick={() => pickPerson(trip.id, p.id)}>
          <Avatars trip={trip} who={[p.id]} named />
          <span>{p.name}</span>
        </button>
      ))}
    </div>
  );
}

/** The cards of a day the group splits up, with the ways between them; how a card and a way look is up to the app. */
export function SplitPlan({
  trip,
  timeline,
  itemIds,
  person,
  list,
  dragging,
  card,
  leg,
}: {
  trip: Trip;
  timeline: DayTimeline;
  /** The day's cards as they are now, also while one is dragged. */
  itemIds: string[];
  person?: string;
  /** Inside an <ol> (the phone). */
  list?: boolean;
  /** Between the cards stays empty while one is dragged, without the list jumping. */
  dragging?: boolean;
  card: (itemId: string, entry?: TimelineEntry) => ReactNode;
  leg: (way: Way) => ReactNode;
}) {
  const t = useT();
  const shown = dayFor(timeline, person);
  const entries = new Map(shown.entries.map((e) => [e.itemId, e]));
  const stretches = stretchesOf(trip, itemIds);
  const Row = list ? "li" : "div";
  const Rows = list ? "ol" : "div";
  const quiet = dragging ? ({ visibility: "hidden" } as const) : undefined;
  const between = (way: Way, key: string, who?: string[]) =>
    way.fromId && (way.legMin == null || way.legMin >= 1) ? (
      <Row key={key} className={who ? "person-leg" : undefined} style={quiet}>
        {who && <Avatars trip={trip} who={who} />}
        {leg(way)}
      </Row>
    ) : null;
  const cards = (ids: string[], skipFirst?: boolean) =>
    ids.flatMap((id, i) => {
      const entry = entries.get(id);
      const ways = !entry || (skipFirst && i === 0) ? [] : entry.ways ? waysOf({ entries: [entry] }) : [entry];
      return [...ways.map((w, k) => between(w, `${id}-way-${k}`, entry?.ways && w.who)), card(id, entry)];
    });

  if (person) {
    return stretches.map((s, i) => {
      if (s.kind === "together") return <Row key={i} className="stretch"><Rows className="stretch-cards">{cards(s.itemIds)}</Rows></Row>;
      const mine = s.lanes.flatMap((l) => (l.who.includes(person) ? l.itemIds : []));
      return (
        <Row key={i} className="stretch">
          <Rows className="stretch-cards">{cards(mine)}</Rows>
          <Meanwhile trip={trip} timeline={timeline} lanes={s.lanes.filter((l) => !l.who.includes(person))} person={person} />
        </Row>
      );
    });
  }

  const all = waysOf(timeline);
  const spare = spareTimes(trip, timeline);
  /** The ways to the next shared card that are drawn in the lane they start from. */
  const inLane = new Set<string>();
  return stretches.map((s, i) => {
    if (s.kind === "together") {
      const first = entries.get(s.itemIds[0]);
      const meeting = i > 0 && first;
      const others = meeting ? all.filter((w) => w.itemId === first.itemId && w.fromId && !inLane.has(`${w.fromId}>${w.itemId}`)) : [];
      return (
        <Row key={i} className="stretch">
          {meeting && <MeetingHead trip={trip} entry={first} />}
          <Rows className="stretch-cards">
            {others.map((w, k) => between(w, `other-${k}`, first?.ways && w.who))}
            {cards(s.itemIds, !!meeting)}
          </Rows>
        </Row>
      );
    }
    const starts = s.lanes.flatMap((l) => l.itemIds.map((id) => entries.get(id)?.start ?? Infinity));
    const from = Math.min(...starts);
    const next = stretches[i + 1];
    const meetId = next?.kind === "together" ? next.itemIds[0] : undefined;
    return (
      <Row key={i} className="stretch apart">
        <h3 className="apart-head">{t(from < 12 * 60 ? "participants.apartMorning" : from < 17 * 60 ? "participants.apartAfternoon" : "participants.apartEvening")}</h3>
        {s.lanes.map((lane) => {
          const last = lane.itemIds.at(-1)!;
          const on = meetId ? all.find((w) => w.itemId === meetId && w.fromId === last) : undefined;
          if (on) inLane.add(`${last}>${meetId}`);
          return (
            <section key={lane.itemIds[0]} className={`lane person-${travellerSlot(trip, lane.who[0])}`} aria-label={whoText(trip, lane.who)}>
              <LaneHead trip={trip} lane={lane} entries={entries} />
              <Rows className="stretch-cards">
                {cards(lane.itemIds)}
                {on && between(on, "on")}
              </Rows>
              {spare.filter((x) => x.afterId === last && x.meetId === meetId).map((x) => <Spare key={x.meetId} trip={trip} spare={x} dayId={timeline.dayId} />)}
            </section>
          );
        })}
        {/* Somebody with nothing of their own yet. */}
        {spare
          .filter((x) => x.meetId === meetId && !s.lanes.some((l) => l.itemIds.at(-1) === x.afterId))
          .map((x) => (
            <section key={x.who.join()} className={`lane person-${travellerSlot(trip, x.who[0])}`} aria-label={whoText(trip, x.who)}>
              <Spare trip={trip} spare={x} dayId={timeline.dayId} />
            </section>
          ))}
      </Row>
    );
  });
}

function LaneHead({ trip, lane, entries }: { trip: Trip; lane: Lane; entries: Map<string, TimelineEntry> }) {
  const first = entries.get(lane.itemIds[0]);
  const last = entries.get(lane.itemIds.at(-1)!);
  return (
    <div className="lane-head">
      <Avatars trip={trip} who={lane.who} named />
      <strong>{whoText(trip, lane.who)}</strong>
      {first && last && (
        <span className="lane-time">
          {first.fixed ? "" : "~"}
          {formatHm(first.start)}–{endText(last)}
        </span>
      )}
    </div>
  );
}

/** When they are together again, and whether everybody makes it. */
function MeetingHead({ trip, entry }: { trip: Trip; entry: TimelineEntry }) {
  const t = useT();
  const lang = useLang();
  const late = entry.issues.some((i) => i.level === "warn");
  const timed = dueAt(trip.items[entry.itemId]) !== undefined;
  const tight = entry.ways?.reduce((a, b) => (b.spareMin < a.spareMin ? b : a));
  return (
    <h3 className="apart-head">
      {t("participants.meetAt", { time: formatHm(entry.due ?? entry.start) })}
      {timed && tight && !late && (
        <span className="make-it">
          <Icon name="check" size={13} />
          {tight.spareMin > 0
            ? t("participants.makeIt", { who: whoText(trip, tight.who) ?? "", min: formatDuration(tight.spareMin, lang) })
            : t("participants.makeItJust")}
        </span>
      )}
    </h3>
  );
}

/** "Ala has 1 h 40 min free" with ideas close by, each a click away from being Ala's. */
function Spare({ trip, spare, dayId }: { trip: Trip; spare: SpareTime; dayId: string }) {
  const t = useT();
  const lang = useLang();
  const { moveItem, updateItem } = useStore.getState();
  const add = (id: string) =>
    undoable(trip.id, t("undo.moved", { title: trip.items[id].title }), () => {
      const day = useStore.getState().trips[trip.id].days.find((d) => d.id === dayId);
      const at = spare.afterId ? (day?.itemIds.indexOf(spare.afterId) ?? -1) + 1 : day?.itemIds.indexOf(spare.meetId);
      moveItem(trip.id, id, dayId, at);
      updateItem(trip.id, id, { who: spare.who });
    });
  return (
    <div className="spare">
      <span>
        <Icon name="clock" size={13} /> {t("participants.free", { who: whoText(trip, spare.who) ?? "", min: formatDuration(spare.min, lang) })}
        {spare.ideas.length > 0 && ` ${t("participants.near")}`}
      </span>
      {spare.ideas.map(({ item }) => (
        <span key={item.id} className="spare-idea">
          <span className="grow">
            {itemIcon(item)} {item.title}
          </span>
          <button className="btn small" aria-label={`${t("board.moveHere")}: ${item.title}`} onClick={() => add(item.id)}>
            {t("board.moveHere")}
          </button>
        </span>
      ))}
    </div>
  );
}

/** What the others do while one person's day is shown. */
function Meanwhile({ trip, timeline, lanes, person }: { trip: Trip; timeline: DayTimeline; lanes: Lane[]; person: string }) {
  const t = useT();
  const entries = new Map(timeline.entries.map((e) => [e.itemId, e]));
  return travellersOf(trip)
    .filter((p) => p.id !== person)
    .flatMap((p) => {
      const ids = lanes.filter((l) => l.who.includes(p.id)).flatMap((l) => l.itemIds);
      const last = ids.length ? entries.get(ids.at(-1)!) : undefined;
      if (!last) return [];
      const titles = ids.map((id) => trip.items[id]?.title).join(", ");
      return [
        <p key={p.id} className="meanwhile">
          <Avatars trip={trip} who={[p.id]} named />
          <span>
            {t("participants.meanwhile", { who: p.name })} <strong>{titles}</strong> {t("participants.until", { time: endText(last) })}
          </span>
        </p>,
      ];
    });
}

/** Adds people one after another, where they are needed: Enter keeps the field open for the next name. */
export function AddPerson({ people, onAdd, onTyping }: { people: Trip["travellers"]; onAdd: (person: Traveller) => void; /** The name not added yet. */ onTyping?: (name: string) => void }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const taken = !!name.trim() && !!travellerNamed({ travellers: people }, name);
  const type = (value: string) => {
    setName(value);
    onTyping?.(value);
  };
  const add = () => {
    if (!name.trim() || taken) return;
    onAdd({ id: newId(), name: name.trim() });
    type("");
  };
  if (!open) {
    return (
      <button type="button" className="add" onClick={() => setOpen(true)}>
        <Icon name="plus" size={16} /> {t("participants.addPerson")}
      </button>
    );
  }
  return (
    <span className="add-person">
      <input
        autoFocus
        maxLength={40}
        value={name}
        placeholder={t("split.addPerson")}
        aria-label={t("split.addPerson")}
        aria-invalid={taken || undefined}
        onChange={(e) => type(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          add();
        }}
      />
      <button type="button" className="btn primary" disabled={!name.trim() || taken} onClick={add}>
        {t("common.add")}
      </button>
      {taken && (
        <span className="error small" role="alert">
          {t("participants.taken")}
        </span>
      )}
    </span>
  );
}

/** Everybody on the trip: added, renamed and – while nothing is theirs yet – taken off. */
export function TravellersField({ trip, value, onChange, onTyping }: { trip: Trip; value: Trip["travellers"]; onChange: (next: Trip["travellers"]) => void; onTyping: (name: string) => void }) {
  const t = useT();
  const [renaming, setRenaming] = useState<Traveller>();
  const rename = () => {
    const name = renaming?.name.trim();
    const other = name && travellerNamed({ travellers: value }, name);
    if (renaming && name && (!other || other.id === renaming.id)) onChange({ ...value, [renaming.id]: { ...value?.[renaming.id], id: renaming.id, name } });
    setRenaming(undefined);
  };
  return (
    <fieldset>
      <legend>{t("participants.travellers")}</legend>
      <div className="who-chips">
        {travellersOf({ travellers: value }).map((p) =>
          renaming?.id === p.id ? (
            <input
              key={p.id}
              autoFocus
              maxLength={40}
              aria-label={t("participants.rename", { name: p.name })}
              value={renaming.name}
              onChange={(e) => setRenaming({ ...renaming, name: e.target.value })}
              onBlur={rename}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                rename();
              }}
            />
          ) : (
            <span key={p.id} className="traveller">
              <button type="button" aria-label={t("participants.rename", { name: p.name })} onClick={() => setRenaming(p)}>
                <Avatars trip={{ travellers: value }} who={[p.id]} named />
                {p.name}
              </button>
              {!isTravellerUsed(trip, p.id) && (
                <button
                  type="button"
                  className="off"
                  aria-label={t("split.remove", { name: p.name })}
                  onClick={() => {
                    const { [p.id]: _off, ...rest } = value ?? {};
                    onChange(rest);
                  }}
                >
                  <Icon name="close" size={14} />
                </button>
              )}
            </span>
          ),
        )}
        <AddPerson people={value} onAdd={(p) => onChange({ ...value, [p.id]: p })} onTyping={onTyping} />
      </div>
      <div className="small muted">{t("participants.travellersHint")}</div>
    </fieldset>
  );
}
