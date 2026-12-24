import { translate } from "./i18n";
import type { ErrorCode } from "./server/errors";
import { readLang } from "./useLang";

/** What went wrong, in the app's language when the error says which one it is. */
export function errorText({ message, code }: { message?: string; code?: ErrorCode }): string {
  return (code && translate(readLang(), `error.${code}`)) || message || translate(readLang(), "error.failed");
}
