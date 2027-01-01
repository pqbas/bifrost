import type { Context } from "hono";
import { API_TOKEN_ERROR, type ErrorResponse } from "@bifrost/shared";
import { loggedMessage, type ServerLog } from "./log/server-log.js";
import { Conflict, DomainError, Forbidden, InvalidInput, InvalidState, NotFound, PayloadTooLarge, StorageError, Unauthorized, Unavailable, UnsupportedMedia } from "./shared/errors.js";

const STATUS_BY_ERROR = [
  [InvalidInput, 400],
  [Unauthorized, 401],
  [Forbidden, 403],
  [NotFound, 404],
  [Conflict, 409],
  [PayloadTooLarge, 413],
  [UnsupportedMedia, 415],
  [StorageError, 500],
  [InvalidState, 500],
  [Unavailable, 503],
] as const;

export function httpErrors(log: ServerLog): (err: Error, c: Context) => Response {
  return (err, c) => {
    const status = STATUS_BY_ERROR.find(([type]) => err instanceof type)?.[1] ?? 500;
    if (status === 500) log.error("http", `${c.req.method} ${new URL(c.req.url).pathname} failed: ${loggedMessage(err)}`, { error: err });
    const code = err instanceof Unauthorized ? API_TOKEN_ERROR : err instanceof DomainError ? err.code : undefined;
    const body: ErrorResponse = { error: err.message, ...(code ? { code } : {}) };
    return c.json<ErrorResponse>(body, status);
  };
}
