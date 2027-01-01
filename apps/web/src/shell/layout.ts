import { useCallback, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

type Stored = string | number | boolean;

function readStored<T extends Stored>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === typeof fallback ? (parsed as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeStored(key: string, value: Stored): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    return;
  }
}

export function usePersisted<T extends Stored>(key: string, initial: () => T): [T, (next: T | ((prev: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => readStored(key, initial()));
  const set = useCallback(
    (next: T | ((prev: T) => T)) => {
      setValue((prev) => {
        const resolved = typeof next === "function" ? (next as (p: T) => T)(prev) : next;
        writeStored(key, resolved);
        return resolved;
      });
    },
    [key],
  );
  return [value, set];
}

export function useResizer(width: number, setWidth: (w: number) => void, min: number, max: number) {
  const start = useRef<{ x: number; w: number } | null>(null);
  return useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      e.preventDefault();
      start.current = { x: e.clientX, w: width };
      const handle = e.currentTarget;
      handle.setPointerCapture(e.pointerId);
      document.body.classList.add("resizing");
      const move = (ev: PointerEvent): void => {
        if (!start.current) return;
        const limit = Math.min(max, window.innerWidth * 0.62);
        setWidth(Math.round(Math.max(min, Math.min(limit, start.current.w + start.current.x - ev.clientX))));
      };
      const up = (): void => {
        start.current = null;
        document.body.classList.remove("resizing");
        handle.removeEventListener("pointermove", move);
        handle.removeEventListener("pointerup", up);
        handle.removeEventListener("pointercancel", up);
      };
      handle.addEventListener("pointermove", move);
      handle.addEventListener("pointerup", up);
      handle.addEventListener("pointercancel", up);
    },
    [width, setWidth, min, max],
  );
}

export interface Hotkey {
  key: string;
  mod?: boolean;
  shift?: boolean;
  allowInInputs?: boolean;
  run: () => void;
}

const isTyping = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));

export function useHotkeys(bindings: Hotkey[]): (el: HTMLElement | null) => (() => void) | undefined {
  const latest = useRef(bindings);
  latest.current = bindings;
  return useCallback((el: HTMLElement | null) => {
    if (!el) return undefined;
    const onKeyDown = (e: KeyboardEvent): void => {
      const mod = e.metaKey || e.ctrlKey;
      const hit = latest.current.find(
        (b) => b.key.toLowerCase() === e.key.toLowerCase() && Boolean(b.mod) === mod && Boolean(b.shift) === e.shiftKey && (b.allowInInputs || !isTyping(e.target)),
      );
      if (!hit) return;
      e.preventDefault();
      hit.run();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}

export const MOD_KEY = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl";
