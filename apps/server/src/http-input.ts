import type { Context } from "hono";
import { InvalidInput } from "./shared/errors.js";

export async function readJsonBody(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    throw new InvalidInput("body must be JSON");
  }
}

export function idParam(c: Context): string {
  const id = c.req.param("id");
  if (!id) throw new InvalidInput("project id is missing");
  return id;
}
