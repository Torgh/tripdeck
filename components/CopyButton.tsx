"use client";

import { useState } from "react";
import { useT } from "@/lib/useLang";

/** Copies `text`, e.g. a prompt for Claude, and says that it did. */
export function CopyButton({ text }: { text: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const copy = () =>
    navigator.clipboard?.writeText(text).then(
      () => setCopied(true),
      () => undefined,
    );
  return (
    <button className="btn small" onClick={copy}>
      {t(copied ? "entry.copied" : "common.copy")}
    </button>
  );
}
