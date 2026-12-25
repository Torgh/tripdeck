import type { DndContextProps } from "@dnd-kit/core";
import { useT } from "./useLang";

/** What a screen reader says while a card is dragged, in the app's language and with the cards' names. */
export function useDragSpeech(nameOf: (id: string) => string): DndContextProps["accessibility"] {
  const t = useT();
  const name = (x: { id: string | number }) => nameOf(String(x.id));
  return {
    screenReaderInstructions: { draggable: t("drag.howTo") },
    announcements: {
      onDragStart: ({ active }) => t("drag.picked", { what: name(active) }),
      onDragOver: ({ active, over }) => (over ? t("drag.over", { what: name(active), where: name(over) }) : undefined),
      onDragEnd: ({ active, over }) =>
        over ? t("drag.dropped", { what: name(active), where: name(over) }) : t("drag.cancelled", { what: name(active) }),
      onDragCancel: ({ active }) => t("drag.cancelled", { what: name(active) }),
    },
  };
}
