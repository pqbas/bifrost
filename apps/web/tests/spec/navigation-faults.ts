// Preload for react-console.spec.test.ts: it injects one fault into the navigation test from outside.
import { afterAll, mock } from "bun:test";
import { join } from "node:path";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { createElement, Fragment } from "react";

const fault = process.env.NAVIGATION_FAULT ?? "";
// Markers are joined at run time, so a source excerpt printed by the runner never contains them.
const marker = (name: string) => ["bifrost", "fault", name].join("-");

// Silent console: a marker in the output can only come from the test's failure message.
console.error = () => {};
console.warn = () => {};
const originals = { error: console.error, warn: console.warn, fetch: globalThis.fetch };

const twoSiblingsSharingAKey = () => createElement(Fragment, null, createElement("i", { key: "same" }), createElement("i", { key: "same" }));

if (fault === "duplicate-key") {
  mock.module(join(import.meta.dir, "../../src/system/ToolsCheck.tsx"), () => ({ ToolsCheck: twoSiblingsSharingAKey }));
}

const inject: Record<string, () => void> = {
  "console-error": () => {
    console.error(marker("first"));
    console.error(marker("second"));
  },
  "console-warn": () => {
    console.warn(marker("first"));
    console.warn(marker("second"));
  },
  "uncaught-error": () => {
    setTimeout(() => {
      throw new Error(marker("first"));
    }, 0);
  },
  "unknown-request": () => {
    fetch(`http://127.0.0.1:47210/api/${marker("request")}`).catch(() => {});
  },
};

const seen = { loadedProjects: new Set<string>(), maxScreens: 0 };
let injected = false;

const register = GlobalRegistrator.register.bind(GlobalRegistrator);
GlobalRegistrator.register = (...args: Parameters<typeof register>) => {
  register(...args);
  new MutationObserver(() => {
    const screens = [...document.querySelectorAll(".app")];
    if (screens.length === 0) return;
    seen.maxScreens = Math.max(seen.maxScreens, screens.length);
    const path = location.pathname;
    if (path.startsWith("/projects/") && !screens.some((s) => s.textContent?.includes("Loading project"))) seen.loadedProjects.add(path);
    if (!injected) {
      injected = true;
      inject[fault]?.();
    }
  }).observe(document, { childList: true, subtree: true, characterData: true });
};

afterAll(() => {
  const report = {
    loadedProjects: seen.loadedProjects.size,
    maxScreens: seen.maxScreens,
    consoleRestored: console.error === originals.error && console.warn === originals.warn,
    fetchRestored: globalThis.fetch === originals.fetch,
    domRemoved: typeof (globalThis as { document?: unknown }).document === "undefined",
  };
  process.stdout.write(`\nNAVIGATION_REPORT ${JSON.stringify(report)}\n`);
});
