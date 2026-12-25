import { closestCenter, DndContext, MouseSensor, TouchSensor, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { arrayMove, SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { useDragSpeech } from "@/lib/useDragSpeech";
import type { HTMLAttributes, ReactNode } from "react";

/** Goes on the part of a card that is held to drag it. */
export type DragHandle = HTMLAttributes<HTMLElement>;

/** A list whose rows are put in order by holding one and dragging it; a plain swipe still scrolls. */
export function SortableList({
  ids,
  onStart,
  onMove,
  nameOf,
  children,
}: {
  ids: string[];
  onStart: () => void;
  /** `id` was dropped; `order` is the whole list as it is now. */
  onMove: (id: string, order: string[]) => void;
  /** What a row is called, for screen readers. */
  nameOf: (id: string) => string;
  children: ReactNode;
}) {
  const sensors = useSensors(
    useSensor(TouchSensor, { activationConstraint: { delay: 300, tolerance: 8 } }),
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
  );
  const speech = useDragSpeech(nameOf);
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    const from = ids.indexOf(String(active.id));
    const to = over ? ids.indexOf(String(over.id)) : -1;
    if (from >= 0 && to >= 0 && from !== to) onMove(String(active.id), arrayMove(ids, from, to));
  };
  return (
    <DndContext
      accessibility={speech}
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragStart={() => {
        navigator.vibrate?.(15);
        onStart();
      }}
      onDragEnd={onDragEnd}
    >
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        <ol className="timeline">{children}</ol>
      </SortableContext>
    </DndContext>
  );
}

export function SortableRow({ id, children }: { id: string; children: (handle: DragHandle) => ReactNode }) {
  const { setNodeRef, listeners, transform, transition, isDragging } = useSortable({ id });
  return (
    <li
      ref={setNodeRef}
      className={isDragging ? "dragging" : undefined}
      style={{ transform: transform ? `translateY(${transform.y}px)` : undefined, transition }}
    >
      {children((listeners ?? {}) as DragHandle)}
    </li>
  );
}
