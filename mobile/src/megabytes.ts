import { LOCALE, type Lang } from "@/lib/i18n";

/** "0.3 MB", "24 MB". */
export function megabytes(bytes: number, lang: Lang): string {
  const mb = bytes / (1024 * 1024);
  return `${Math.max(0.1, mb).toLocaleString(LOCALE[lang], { maximumFractionDigits: mb < 10 ? 1 : 0 })} MB`;
}
