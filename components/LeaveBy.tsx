import { leaveByText } from "@/lib/timeline";
import { useLang } from "@/lib/useLang";
import { Icon } from "./Icon";

/** "leave by 09:40" on the way to a card with a fixed time: the one thing on that line not to miss. */
export function LeaveBy({ at }: { at: number }) {
  const lang = useLang();
  return (
    <strong className="leave-by">
      <Icon name="clock" size={13} />
      {leaveByText(at, lang)}
    </strong>
  );
}
