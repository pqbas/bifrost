import type { Context } from "hono";
import { API_TOKEN_ERROR, type ErrorResponse } from "@bifrost/shared";
import { Conflict, Forbidden, InvalidInput, InvalidState, NotFound, StorageError, Unauthorized, Unavailable, UnsupportedMedia } from "./shared/errors.js";

const STATUS_BY_ERROR = [
  [InvalidInput, 400],
  [Unauthorized, 401],
  [Forbidden, 403],
  [NotFound, 404],
  [Conflict, 409],
  [UnsupportedMedia, 415],
  [StorageError, 500],
  [InvalidState, 500],
  [Unavailable, 503],
] as const;

export function httpErrors(err: Error, c: Context): Response {
  const status = STATUS_BY_ERROR.find(([type]) => err instanceof type)?.[1];
  if (status === undefined) console.error(err);
  const body: ErrorResponse = err instanceof Unauthorized ? { error: err.message, code: API_TOKEN_ERROR } : { error: err.message };
  return c.json<ErrorResponse>(body, status ?? 500);
}
