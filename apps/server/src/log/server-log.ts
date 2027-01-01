import { DomainError } from "../shared/errors.js";
import { createRedactor, type SecretSources } from "./redact.js";

export type LogModule = "deploy" | "diagram" | "handoff" | "http" | "terraform" | "web";
export type LogLevel = "warn" | "error";
export type Failure = { error: unknown } | { stack: string };

export interface ServerLog {
  warn(module: LogModule, message: string): void;
  error(module: LogModule, message: string, failure: Failure): void;
}

export interface ServerLogOptions extends SecretSources {
  write?: (level: LogLevel, entry: string) => void;
  now?: () => Date;
}

const INDENT = "    ";
const MAX_CAUSES = 5;
const CONTROL = /[\x00-\x1f\x7f-\x9f\u2028\u2029]/g;

const oneLine = (text: string): string => text.replace(CONTROL, " ");

function attempt<T>(read: () => T, fallback: T): T {
  try {
    return read();
  } catch {
    return fallback;
  }
}

export const loggedMessage = (err: unknown): string =>
  attempt(() => (err instanceof DomainError ? err.logText : String(err instanceof Error ? err.message : err)), "unknown error");

const stackWithoutQuotedData = (err: unknown): string =>
  attempt(() => {
    if (!(err instanceof Error) || typeof err.stack !== "string") return "";
    if (!(err instanceof DomainError) || !err.message || err.logText === err.message) return err.stack;
    return err.stack.split(err.message).join(err.logText);
  }, "");

const causeOf = (err: unknown): unknown => attempt(() => (err instanceof Error ? err.cause : undefined), undefined);

const stackLines = (stack: string): string[] =>
  stack
    .split(/\r\n|\n|\r/)
    .map((line) => oneLine(line).trimEnd())
    .filter(Boolean)
    .map((line) => (line.startsWith(INDENT) ? line : INDENT + line.trimStart()));

const printToConsole = (level: LogLevel, entry: string): void => (level === "warn" ? console.warn(entry) : console.error(entry));

export function createServerLog({ write = printToConsole, now = () => new Date(), ...sources }: ServerLogOptions): ServerLog {
  const redact = createRedactor(sources);

  const firstLine = (level: LogLevel, module: LogModule, message: string): string =>
    `${now().toISOString()} ${level} [${module}] ${oneLine(redact(message))}`;

  const failureLines = (failure: Failure): string[] => {
    const own = stackLines(redact("stack" in failure ? failure.stack : stackWithoutQuotedData(failure.error)));
    const lines = own.length ? own : [`${INDENT}(no stack)`];
    let cause = "error" in failure ? causeOf(failure.error) : undefined;
    for (let n = 0; n < MAX_CAUSES && cause !== undefined; n++) {
      lines.push(`${INDENT}Caused by: ${oneLine(redact(loggedMessage(cause)))}`, ...stackLines(redact(stackWithoutQuotedData(cause))));
      cause = causeOf(cause);
    }
    return lines;
  };

  const writeIgnoringFailures = (level: LogLevel, entry: () => string): void => attempt(() => write(level, entry()), undefined);

  return {
    warn: (module, message) => writeIgnoringFailures("warn", () => firstLine("warn", module, message)),
    error: (module, message, failure) =>
      writeIgnoringFailures("error", () => [firstLine("error", module, message), ...failureLines(failure)].join("\n")),
  };
}

export const defaultServerLog: ServerLog = createServerLog({});
