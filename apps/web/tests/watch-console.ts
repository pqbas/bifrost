import { format } from "node:util";

export interface ConsoleWatch {
  /** Throws quoting the first `console.error` or `console.warn`, if there was one. */
  assertClean(): void;
  stop(): void;
}

/** Listens to `console.error` and `console.warn` without printing them. Nothing is allowlisted. */
export function watchConsole(): ConsoleWatch {
  const { error, warn } = console;
  let first: string | null = null;
  const record =
    (method: "error" | "warn") =>
    (...args: unknown[]): void => {
      first ??= `console.${method} during the walk: ${format(...args.map((arg) => (arg instanceof Error ? String(arg) : arg)))}`;
    };
  console.error = record("error");
  console.warn = record("warn");
  return {
    assertClean() {
      if (first !== null) throw new Error(first);
    },
    stop() {
      console.error = error;
      console.warn = warn;
    },
  };
}
