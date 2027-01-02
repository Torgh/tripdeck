"use client";

import { errorText } from "./errorText";
import type { ErrorCode } from "./server/errors";

/** Its message is in the app's language. */
export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: ErrorCode,
  ) {
    super(message);
  }
}

/** Answers an API route without a server; throws an error with an HTTP `status`, as the routes do. */
export type LocalApi = (url: string, body: unknown, signal?: AbortSignal) => Promise<unknown>;

let localApi: LocalApi | undefined;

/** The phone app has no TripDeck server: it answers the API routes itself (mobile/src/api.ts). */
export function answerLocally(api: LocalApi | undefined) {
  localApi = api;
}

/** Whether TripDeck's own server is there: in the web app, not in the phone app. */
export const hasServer = () => !localApi;

/** POSTs JSON to one of the app's API routes and throws the server's `{ error }` message on failure. */
export async function postJSON<T>(url: string, body: unknown, signal?: AbortSignal): Promise<T> {
  if (localApi) {
    try {
      return (await localApi(url, body, signal)) as T;
    } catch (err) {
      const { name, message, status, code } = err as Error & { status?: number; code?: ErrorCode };
      if (name === "AbortError") throw err;
      throw new ApiError(errorText({ message, code }), status ?? 500, code);
    }
  }
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
  } catch (err) {
    if ((err as Error).name === "AbortError") throw err;
    throw new ApiError(errorText({ code: "offline" }), 0, "offline");
  }
  const data = (await res.json().catch(() => ({}))) as T & { error?: string; code?: ErrorCode };
  if (!res.ok) throw new ApiError(errorText({ message: data.error, code: data.code }), res.status, data.code);
  return data;
}

/** Reads a file as base64 without the data-URL prefix. */
export function fileToBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}
