import { GlobalRegistrator } from "@happy-dom/global-registrator";
import * as React from "react";
import { createFakeApi, type FakeProject } from "./fake-api";

const ORIGIN = "http://127.0.0.1:47210";
const WAIT_LIMIT_MS = 2000;
const WAIT_STEP_MS = 5;

export interface MountAppOptions {
  path: string;
  projects: readonly FakeProject[];
}

export interface MountedApp {
  container: HTMLElement;
  /** Every request the app sent, as "METHOD /path?query". */
  requests: readonly string[];
  /** Runs an action, such as a click, and applies the updates it causes. */
  perform(action: () => void | Promise<void>): Promise<void>;
  waitFor(isReady: () => boolean, what: string): Promise<void>;
  /** Unmounts the app and restores `fetch` and every browser global. */
  unmount(): Promise<void>;
}

/** happy-dom has no `EventSource`. This one never emits. */
class SilentEventSource {
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  addEventListener(): void {}
  close(): void {}
}

/** Replaces a global and returns the function that puts back what was there. */
function replaceGlobal(name: string, value: unknown): () => void {
  const previous = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  return () => {
    if (previous) Object.defineProperty(globalThis, name, previous);
    else Reflect.deleteProperty(globalThis, name);
  };
}

async function waitFor(isReady: () => boolean, what: string): Promise<void> {
  const deadline = Date.now() + WAIT_LIMIT_MS;
  while (!isReady()) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`);
    // React applies updates when an act scope ends, so each check needs its own.
    await React.act(async () => {
      await Bun.sleep(WAIT_STEP_MS);
    });
  }
}

/** Mounts the whole `App` in happy-dom at `path`, with a fake API that serves `projects`. */
export async function mountApp({ path, projects }: MountAppOptions): Promise<MountedApp> {
  if (typeof React.act !== "function") {
    throw new Error(`React is not running in development mode (NODE_ENV=${process.env.NODE_ENV}), so it prints no key warnings.`);
  }
  const api = createFakeApi(projects, globalThis.Response);
  const cleanups: (() => void | Promise<void>)[] = [];
  const cleanUp = async (): Promise<void> => {
    const cleanup = cleanups.pop();
    if (!cleanup) return;
    try {
      await cleanup();
    } finally {
      await cleanUp();
    }
  };

  GlobalRegistrator.register({ url: ORIGIN + path });
  cleanups.push(() => GlobalRegistrator.unregister());
  try {
    globalThis.fetch = api.fetch as typeof fetch;
    cleanups.push(replaceGlobal("EventSource", SilentEventSource), replaceGlobal("IS_REACT_ACT_ENVIRONMENT", true));

    // App modules read `document` and `localStorage` when they load, so they wait for happy-dom.
    const { createRoot } = await import("react-dom/client");
    const { App } = await import("../src/App");
    const container = document.createElement("div");
    document.body.append(container);
    cleanups.push(() => container.remove());
    const root = createRoot(container);
    cleanups.push(() => React.act(async () => root.unmount()));
    await React.act(async () => root.render(<App />));

    return {
      container,
      requests: api.requests,
      perform: (action) =>
        React.act(async () => {
          await action();
        }),
      waitFor,
      unmount: cleanUp,
    };
  } catch (error) {
    await cleanUp();
    throw error;
  }
}
