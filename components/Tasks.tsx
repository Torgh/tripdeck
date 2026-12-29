"use client";

import { useState } from "react";
import { countdown, undatedTodos, withStep, type CountdownStep } from "@/lib/countdown";
import { newId, useStore } from "@/lib/store";
import { dayDate, formatDayLabel } from "@/lib/time";
import { ownTasks, todoLabel, type Todo } from "@/lib/todo";
import type { Trip, TripTask } from "@/lib/types";
import { undoable } from "@/lib/undo";
import { useLang, useT } from "@/lib/useLang";
import { Icon } from "./Icon";

/** Changing the traveller's own to-dos. */
export function useTasks(trip: Trip) {
  const t = useT();
  const updateTrip = useStore((s) => s.updateTrip);
  const save = (task: TripTask) => updateTrip(trip.id, { tasks: { ...trip.tasks, [task.id]: task } });
  return {
    save,
    remove: (task: TripTask) => {
      const { [task.id]: _removed, ...rest } = trip.tasks ?? {};
      undoable(trip.id, t("undo.deleted", { title: task.title }), () => updateTrip(trip.id, { tasks: rest }));
    },
    step: (step: string, done: boolean) => updateTrip(trip.id, { tasks: withStep(trip, step, done) }),
  };
}

export function AddTask({ trip }: { trip: Trip }) {
  const t = useT();
  const { save } = useTasks(trip);
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");
  return (
    <form
      className="task-add"
      onSubmit={(e) => {
        e.preventDefault();
        if (!title.trim()) return;
        save({ id: newId(), title: title.trim(), createdAt: new Date().toISOString(), ...(due ? { due } : {}) });
        setTitle("");
        setDue("");
      }}
    >
      <input value={title} maxLength={200} placeholder={t("todoDialog.addTask")} aria-label={t("todoDialog.addTask")} onChange={(e) => setTitle(e.target.value)} />
      <label className="small muted">
        {t("todoDialog.due")}
        <input type="date" value={due} onChange={(e) => setDue(e.target.value)} />
      </label>
      <button className="btn primary" disabled={!title.trim()}>
        {t("common.add")}
      </button>
    </form>
  );
}

/** One to-do of the traveller's own: ticked off, given another day or removed. */
export function TaskRow({ trip, task }: { trip: Trip; task: TripTask }) {
  const t = useT();
  const { save, remove } = useTasks(trip);
  return (
    <div className="task-row">
      <label className={`check grow${task.done ? " done" : ""}`}>
        <input type="checkbox" checked={!!task.done} onChange={(e) => save({ ...task, done: e.target.checked })} />
        <span>
          {task.title}
          {task.diveDeck && <span className="small muted"> · {t("todoDialog.fromDiveDeck")}</span>}
        </span>
      </label>
      {!task.done && (
        <input type="date" value={task.due ?? ""} aria-label={t("todoDialog.dueOf", { task: task.title })} onChange={(e) => save({ ...task, due: e.target.value || undefined })} />
      )}
      {!task.diveDeck && (
        <button type="button" className="icon-btn" aria-label={`${t("common.remove")}: ${task.title}`} title={t("common.remove")} onClick={() => remove(task)}>
          <Icon name="close" size={14} />
        </button>
      )}
    </div>
  );
}

export function DoneTasks({ trip }: { trip: Trip }) {
  const t = useT();
  const done = ownTasks(trip).filter((task) => task.done);
  if (!done.length) return null;
  return (
    <details className="tasks-done">
      <summary className="small muted">{t("todoDialog.doneTasks", { n: done.length })}</summary>
      {done.map((task) => (
        <TaskRow key={task.id} trip={trip} task={task} />
      ))}
    </details>
  );
}

/** The days left before the trip and what each holds. */
export function Countdown({ trip, now, onTodo, onStep }: { trip: Trip; now: Date; onTodo: (todo: Todo) => void; onStep: (open: NonNullable<CountdownStep["open"]>) => void }) {
  const t = useT();
  const lang = useLang();
  const { step } = useTasks(trip);
  const row = (todo: Todo, key: string) =>
    todo.kind === "task" ? (
      <TaskRow key={key} trip={trip} task={todo.task} />
    ) : (
      <button key={key} type="button" className="days-left-todo" onClick={() => onTodo(todo)}>
        <span className="grow">{todoLabel(todo, lang, now)}</span>
        <Icon name="open" size={14} />
      </button>
    );
  const undated = undatedTodos(trip, now);
  return (
    <div className="days-left">
      {countdown(trip, now, lang).map((day, i) => (
        <section key={day.date}>
          <h3>
            {i === 0 ? t("countdown.today") : formatDayLabel(dayDate(day.date, 0), lang)}
            <span className="muted"> · {day.left > 0 ? t("countdown.left", { n: day.left }) : t("countdown.startDay")}</span>
          </h3>
          {!day.todos.length && !day.steps.length && <p className="small muted">{t("countdown.nothingToday")}</p>}
          {day.todos.map((todo, n) => row(todo, `${day.date}-${n}`))}
          {day.steps.map((s) => (
            <div key={s.step} className="task-row">
              <label className={`check grow${s.done ? " done" : ""}`}>
                <input type="checkbox" checked={s.done} onChange={(e) => step(s.step, e.target.checked)} />
                <span>
                  <span aria-hidden>{s.icon}</span> {s.label}
                </span>
              </label>
              {s.open && (
                <button type="button" className="btn small" onClick={() => onStep(s.open!)}>
                  {t("todoDialog.show")}
                </button>
              )}
            </div>
          ))}
        </section>
      ))}
      {undated.length > 0 && (
        <section>
          <h3>{t("countdown.undated")}</h3>
          {undated.map((todo, n) => row(todo, `undated-${n}`))}
        </section>
      )}
    </div>
  );
}
