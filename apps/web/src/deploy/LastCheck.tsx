import { useSyncExternalStore, type ReactElement } from "react";
import { ago } from "../github/format";

const MINUTE_MS = 60_000;

const everyMinute = (onMinute: () => void): (() => void) => {
  const timer = setInterval(onMinute, MINUTE_MS);
  return () => clearInterval(timer);
};
const currentMinute = (): number => Math.floor(Date.now() / MINUTE_MS);

export function LastCheck({ at }: { at: string | null }): ReactElement {
  useSyncExternalStore(everyMinute, currentMinute, currentMinute);
  return (
    <span className="sync-time" title={at ? new Date(at).toLocaleString() : undefined}>
      {`Last successful check: ${ago(at)}`}
    </span>
  );
}
