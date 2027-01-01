import { readFile } from "node:fs/promises";

export const UNEXPECTED_FORMAT = "not the expected format";
const NOT_JSON = "not valid JSON";

export type JsonFile = { state: "absent" } | { state: "json"; value: unknown } | { state: "failed"; cause: string };

const codeOf = (err: unknown): string | null => (err instanceof Error && "code" in err && typeof err.code === "string" ? err.code : null);

export function isAbsent(err: unknown): boolean {
  const code = codeOf(err);
  return code === "ENOENT" || code === "ENOTDIR";
}

export const readFailure = (err: unknown): string => `cannot be read (${codeOf(err) ?? "unknown error"})`;

export async function readJsonFile(file: string): Promise<JsonFile> {
  let bytes: Uint8Array;
  try {
    bytes = await readFile(file);
  } catch (err) {
    return isAbsent(err) ? { state: "absent" } : { state: "failed", cause: readFailure(err) };
  }
  try {
    return { state: "json", value: JSON.parse(new TextDecoder().decode(bytes)) };
  } catch {
    return { state: "failed", cause: NOT_JSON };
  }
}

export async function readStored<T>(file: string, parse: (value: unknown) => T | null, warn: (message: string) => void): Promise<T | null> {
  const read = await readJsonFile(file);
  if (read.state === "absent") return null;
  if (read.state === "failed") {
    warn(`${file}: ${read.cause}`);
    return null;
  }
  const parsed = parse(read.value);
  if (parsed === null) warn(`${file}: ${UNEXPECTED_FORMAT}`);
  return parsed;
}
