import { BudgetDialog } from "@/components/BudgetDialog";
import { ClimateDialog } from "@/components/ClimateDialog";
import { EntryDialog } from "@/components/EntryDialog";
import { FindDialog } from "@/components/FindDialog";
import { ItemEditor, type EditorTarget } from "@/components/ItemEditor";
import { OptimizeDialog } from "@/components/OptimizeDialog";
import { OutlineDialog } from "@/components/OutlineDialog";
import { PackingDialog } from "@/components/PackingDialog";
import { ShareDialog } from "@/components/ShareDialog";
import { SuggestDialog } from "@/components/SuggestDialog";
import { SummaryDialog } from "@/components/SummaryDialog";
import { TodoDialog } from "@/components/TodoDialog";
import { TripSettings } from "@/components/TripSettings";
import type { DayWarning } from "@/lib/dayRail";
import type { Budget } from "@/lib/money";
import type { DayTimeline } from "@/lib/timeline";
import type { Todo } from "@/lib/todo";
import type { ContainerId, Trip } from "@/lib/types";
import { AskClaudeDialog } from "./AskClaudeDialog";
import { OfflineMapDialog } from "./OfflineMapDialog";
import { PhoneJournal } from "./PhoneJournal";
import { EmergencyCard } from "./EmergencyCard";
import { ExpenseDialog } from "@/components/ExpenseForm";

export type Dialog =
  | { kind: "editor"; target: EditorTarget }
  | { kind: "suggest"; container: ContainerId; anchorItemId?: string }
  | { kind: "optimize"; dayId: string }
  | { kind: "budget"; atSplit?: boolean }
  | { kind: "journal"; day?: number }
  /** `question`: already written, to send or change. */
  | { kind: "ask"; day?: number; question?: string }
  /** A new one, or `id` to change. */
  | { kind: "expense"; day?: number; id?: string }
  | { kind: "settings" | "todo" | "entry" | "emergency" | "climate" | "summary" | "outline" | "share" | "packing" | "offlineMap" | "find" };

/**
 * The desktop app's own dialogs (components/), full screen on the phone (dialogs.css). In-app AI needs
 * the API key kept on the PC, so here they work as on a PC without one.
 */
export function TripDialogs({
  dialog,
  trip,
  timelines,
  now,
  budget,
  todos,
  warnings,
  open,
  onReveal,
  onDeleted,
  onAddFile,
}: {
  dialog: Dialog;
  trip: Trip;
  timelines: DayTimeline[];
  now: Date;
  budget?: Budget;
  todos: Todo[];
  warnings: DayWarning[];
  /** Opens another dialog instead of this one; none closes it. */
  open: (dialog?: Dialog) => void;
  onReveal: (itemId: string) => void;
  onDeleted: () => void;
  /** Keeps a voucher picked for a new card. */
  onAddFile: (tripId: string, itemId: string, file: File) => Promise<unknown>;
}) {
  const close = () => open();
  const edit = (itemId: string) => open({ kind: "editor", target: { kind: "edit", itemId } });
  switch (dialog.kind) {
    case "editor":
      return <ItemEditor trip={trip} target={dialog.target} ai={false} onClose={close} onAddFile={onAddFile} />;
    case "suggest":
      return <SuggestDialog trip={trip} container={dialog.container} anchorItemId={dialog.anchorItemId} ai={false} onClose={close} />;
    case "optimize":
      return <OptimizeDialog trip={trip} dayId={dialog.dayId} ai={false} onClose={close} />;
    case "ask":
      return <AskClaudeDialog trip={trip} timelines={timelines} day={dialog.day} initialQuestion={dialog.question} onClose={close} />;
    case "settings":
      return <TripSettings trip={trip} onDeleted={onDeleted} onClose={close} />;
    case "budget":
      return budget ? <BudgetDialog trip={trip} budget={budget} atSplit={dialog.atSplit} openSettings={!dialog.atSplit} onEdit={edit} onClose={close} /> : null;
    case "expense":
      return <ExpenseDialog trip={trip} currency={budget?.currency ?? "EUR"} day={dialog.day} expenseId={dialog.id} onClose={close} />;
    case "entry":
      return <EntryDialog trip={trip} onClose={close} />;
    case "emergency":
      return <EmergencyCard trip={trip} now={now} onClose={close} />;
    case "outline":
      return <OutlineDialog trip={trip} onClose={close} />;
    case "share":
      return <ShareDialog trip={trip} timelines={timelines} onClose={close} />;
    case "packing":
      return <PackingDialog trip={trip} onEdit={edit} onClose={close} />;
    case "journal":
      return <PhoneJournal trip={trip} day={dialog.day} onClose={close} />;
    case "offlineMap":
      return <OfflineMapDialog trip={trip} onClose={close} />;
    case "climate":
      return <ClimateDialog trip={trip} onClose={close} />;
    case "summary":
      return <SummaryDialog trip={trip} timelines={timelines} budget={budget} onClose={close} />;
    case "find":
      return (
        <FindDialog
          trip={trip}
          onReveal={(itemId) => {
            close();
            onReveal(itemId);
          }}
          onClose={close}
        />
      );
    case "todo":
      return (
        <TodoDialog
          trip={trip}
          todos={todos}
          warnings={warnings}
          onReveal={(itemId) => {
            close();
            onReveal(itemId);
          }}
          onEdit={edit}
          onAddStay={(dayId) => open({ kind: "editor", target: { kind: "new", container: dayId, type: "stay" } })}
          onEntry={() => open({ kind: "entry" })}
          onStep={(kind) => open({ kind })}
          onClose={close}
        />
      );
  }
}
