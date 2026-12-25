"use client";

import type { DayWarning } from "@/lib/dayRail";
import { flag } from "@/lib/entry";
import { tripDayTitle } from "@/lib/itinerary";
import { dayDate, formatDayLabel } from "@/lib/time";
import { useState } from "react";
import { useStore } from "@/lib/store";
import { isOverdue, type Todo } from "@/lib/todo";
import { itemIcon, type Booking, type Item, type Trip } from "@/lib/types";
import { undoable } from "@/lib/undo";
import { useLang, useT } from "@/lib/useLang";
import { Icon } from "./Icon";
import { StatusChip } from "./StatusChip";
import { Modal } from "./Modal";

/**
 * Warnings on the days' cards, visas and forms to apply for, bookings still to make or confirm, and
 * nights without a bed – each one click from being sorted out.
 */
export function TodoDialog({
  trip,
  todos,
  warnings,
  onReveal,
  onEdit,
  onAddStay,
  onEntry,
  onClose,
}: {
  trip: Trip;
  todos: Todo[];
  warnings: DayWarning[];
  /** Show a card on the board. */
  onReveal: (itemId: string) => void;
  onEdit: (itemId: string) => void;
  onAddStay: (dayId: string) => void;
  onEntry: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const lang = useLang();
  const day = (i: number) => tripDayTitle(trip, i, lang);
  const updateItem = useStore((s) => s.updateItem);
  const book = (item: Item, change: Partial<Booking>) =>
    undoable(trip.id, t("undo.edited", { title: item.title }), () => updateItem(trip.id, item.id, { booking: { ...item.booking, ...change } }));
  return (
    <Modal title={t("todoDialog.title")} onClose={onClose}>
      {todos.length === 0 && warnings.length === 0 && <p className="muted">{t("todoDialog.empty")}</p>}
      {warnings.length > 0 && (
        <>
          <h3 className="todo-group warn">{t("todoDialog.warnings")}</h3>
          <ul className="todo-list">
            {warnings.map((w, n) => (
              <li key={`${w.item.id}-${n}`}>
                <span className="todo-icon warn">
                  <Icon name="warn" />
                </span>
                <span className="grow">
                  <strong>{w.item.title}</strong>
                  <span className="muted"> · {day(w.dayIndex)}</span>
                  <br />
                  <span className="small">{w.message}</span>
                </span>
                <button className="btn small" onClick={() => onReveal(w.item.id)}>
                  {t("todoDialog.show")}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {todos.length > 0 && warnings.length > 0 && <h3 className="todo-group">{t("todoDialog.bookings")}</h3>}
      {todos.length > 0 && (
        <ul className="todo-list">
          {todos.map((todo) =>
            todo.kind === "entry" ? (
              <li key={`entry-${todo.country.code}-${todo.requirement.title}`}>
                <span className="grow">
                  {flag(todo.country.code)} <strong>{todo.requirement.title}</strong>
                  <span className="muted"> · {todo.country.name}</span>
                  {todo.requirement.dueBy && (
                    <>
                      <br />
                      <DueBadge dueBy={todo.requirement.dueBy} />
                    </>
                  )}
                </span>
                <button className="btn small" onClick={onEntry}>
                  {t("todoDialog.details")}
                </button>
              </li>
            ) : todo.kind === "reference" ? (
              <li key={`ref-${todo.item.id}`}>
                <span className="grow">
                  {itemIcon(todo.item)} <strong>{todo.item.title}</strong>
                  <span className="muted"> · {day(todo.dayIndex)}</span>
                  <br />
                  <span className="badge">{t("todoDialog.noReference")}</span>
                  {todo.item.booking?.provider && <span className="muted"> · {todo.item.booking.provider}</span>}
                  <ReferenceField title={todo.item.title} onSave={(reference) => book(todo.item, { reference })} />
                </span>
                <button className="btn small" onClick={() => onEdit(todo.item.id)}>
                  {t("common.edit")}
                </button>
              </li>
            ) : todo.kind === "night" ? (
              <li key={`night-${todo.dayIndex}`}>
                <span className="grow">
                  🌙 <strong>
                    {todo.nights > 1
                      ? t("todoDialog.nightsAfter", { from: todo.dayIndex + 1, to: todo.dayIndex + todo.nights })
                      : t("todoDialog.nightAfter", { day: day(todo.dayIndex) })}
                  </strong>
                  <span className="muted">{t("todoDialog.nowhere")}</span>
                </span>
                <button className="btn small" onClick={() => onAddStay(trip.days[todo.dayIndex].id)}>
                  {t("todoDialog.addStay")}
                </button>
              </li>
            ) : (
              <li key={todo.item.id}>
                <span className="grow">
                  {itemIcon(todo.item)} <strong>{todo.item.title}</strong>
                  <span className="muted"> · {todo.dayIndex === undefined ? t("common.ideas") : day(todo.dayIndex)}</span>
                  <br />
                  <StatusChip status={todo.status} />
                  {todo.item.booking?.bookBy && (
                    <span style={{ marginLeft: 4 }}>
                      <DueBadge dueBy={todo.item.booking.bookBy} />
                    </span>
                  )}
                  {todo.item.booking?.provider && <span className="muted"> · {todo.item.booking.provider}</span>}
                </span>
                <span className="todo-actions">
                  <button
                    className="btn small primary"
                    aria-label={`${t(todo.status === "todo" ? "todoDialog.booked" : "todoDialog.confirmed")}: ${todo.item.title}`}
                    onClick={() => book(todo.item, { status: "confirmed" })}
                  >
                    <Icon name="check" size={14} />
                    {t(todo.status === "todo" ? "todoDialog.booked" : "todoDialog.confirmed")}
                  </button>
                  <button className="btn small" onClick={() => onEdit(todo.item.id)}>
                    {t("common.edit")}
                  </button>
                </span>
              </li>
            ),
          )}
        </ul>
      )}
    </Modal>
  );
}

/** The booking number, typed in without opening the card. */
function ReferenceField({ title, onSave }: { title: string; onSave: (reference: string) => void }) {
  const t = useT();
  const [value, setValue] = useState("");
  return (
    <form
      className="todo-reference"
      onSubmit={(e) => {
        e.preventDefault();
        if (value.trim()) onSave(value.trim());
      }}
    >
      <input
        value={value}
        placeholder={t("todoDialog.reference")}
        aria-label={`${t("todoDialog.reference")}: ${title}`}
        onChange={(e) => setValue(e.target.value)}
      />
      <button className="btn small" disabled={!value.trim()}>
        {t("common.save")}
      </button>
    </form>
  );
}

/** "by Wed 16 Dec", or "overdue: Wed 16 Dec" in red once the day has passed. */
function DueBadge({ dueBy }: { dueBy: string }) {
  const t = useT();
  const lang = useLang();
  const date = formatDayLabel(dayDate(dueBy, 0), lang);
  return isOverdue(dueBy) ? (
    <span className="badge overdue">{t("common.overdue", { date })}</span>
  ) : (
    <span className="badge status-pending">{t("todoDialog.by", { date })}</span>
  );
}
