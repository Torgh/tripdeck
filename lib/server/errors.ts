import type { Key } from "../i18n";

/** Errors the app can say in its own language: the texts are under `error` in lib/i18n. */
export type ErrorCode = Key extends infer K ? (K extends `error.${infer Code}` ? Code : never) : never;

/** An error with an HTTP status, shared by the API routes and the MCP server (which reads the English message). */
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: ErrorCode,
  ) {
    super(message);
  }
}
