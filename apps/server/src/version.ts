import { ROOT_VERSION } from "../root-package.js";

/** Stamped by `bun build --compile --define BIFROST_BUILD=…` in packaged binaries; a source checkout reports "dev". */
declare const BIFROST_BUILD: string | undefined;

export const APP_VERSION: string = ROOT_VERSION;
export const APP_BUILD: string = typeof BIFROST_BUILD === "string" ? BIFROST_BUILD : "dev";
/** Names one exact build: the folder under `server/Versions/` and what the app compares to reuse a server. */
export const VERSION_ID = `${APP_VERSION}-${APP_BUILD}`;
