"use client";

import type { BookingStatus } from "@/lib/types";
import { useT } from "@/lib/useLang";
import { Icon, type IconName } from "./Icon";

const STATUS_ICON: Record<BookingStatus, IconName> = { confirmed: "check", pending: "clock", todo: "edit" };

/** Where a booking stands, the same in both apps: green confirmed, amber waiting, blue still to book. */
export function StatusChip({ status }: { status: BookingStatus }) {
  const t = useT();
  return (
    <span className={`status-chip ${status}`}>
      <Icon name={STATUS_ICON[status]} size={12} />
      {t(`bookingStatus.${status}`)}
    </span>
  );
}
