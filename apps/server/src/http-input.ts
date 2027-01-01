import type { Context } from "hono";
import { InvalidInput, PayloadTooLarge } from "./shared/errors.js";

const NOT_JSON = "body must be JSON";

export async function readJsonBody(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    throw new InvalidInput(NOT_JSON);
  }
}

async function readTextUpTo(maxBytes: number, body: ReadableStream<Uint8Array>): Promise<string | null> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let size = 0;
  for (let part = await reader.read(); !part.done; part = await reader.read()) {
    size += part.value.byteLength;
    if (size > maxBytes) {
      void reader.cancel().catch(() => undefined);
      return null;
    }
    text += decoder.decode(part.value, { stream: true });
  }
  return text + decoder.decode();
}

export async function readLimitedJsonBody(c: Context, maxBytes: number, tooLargeMessage: string): Promise<unknown> {
  if (Number(c.req.header("content-length")) > maxBytes) throw new PayloadTooLarge(tooLargeMessage);
  const { body } = c.req.raw;
  const text = body
    ? await readTextUpTo(maxBytes, body).catch(() => {
        throw new InvalidInput(NOT_JSON);
      })
    : "";
  if (text === null) throw new PayloadTooLarge(tooLargeMessage);
  try {
    return JSON.parse(text);
  } catch {
    throw new InvalidInput(NOT_JSON);
  }
}

export function idParam(c: Context): string {
  const id = c.req.param("id");
  if (!id) throw new InvalidInput("project id is missing");
  return id;
}
