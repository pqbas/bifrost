import { useCallback, useEffect, useState } from "react";

export type Theme = "light" | "dark";
const KEY = "bifrost-theme";
const media = (): MediaQueryList => window.matchMedia("(prefers-color-scheme: dark)");

function stored(): Theme | null {
  try {
    const v = localStorage.getItem(KEY);
    return v === "light" || v === "dark" ? v : null;
  } catch {
    return null;
  }
}

/** Light/dark theme: follows the OS until the user picks one, then remembers it. */
export function useTheme(): { theme: Theme; toggle: () => void } {
  const [theme, setTheme] = useState<Theme>(() => stored() ?? (media().matches ? "dark" : "light"));

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  // Track OS changes only while the user hasn't made an explicit choice.
  useEffect(() => {
    const mq = media();
    const onChange = (e: MediaQueryListEvent): void => {
      if (stored() === null) setTheme(e.matches ? "dark" : "light");
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const toggle = useCallback(() => {
    setTheme((t) => {
      const next: Theme = t === "dark" ? "light" : "dark";
      try {
        localStorage.setItem(KEY, next);
      } catch {
        /* storage unavailable: keep the choice for this session only */
      }
      return next;
    });
  }, []);

  return { theme, toggle };
}
