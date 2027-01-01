import { checkName, choice, compact, lowerHyphenName, overridesOf, text } from "../fields.js";
import { derivedGoogleName } from "./names.js";
import { defineGoogleBlock } from "./contract.js";
import type { Settings } from "../kind.js";

export const EVENTARC_STORAGE_EVENTS = ["finalized", "deleted", "archived", "metadataUpdated"] as const;
export type EventarcStorageEvent = (typeof EVENTARC_STORAGE_EVENTS)[number];

export interface EventarcProperties {
  kind: "eventarc";
  triggerName?: string;
  storageEvent?: EventarcStorageEvent;
}

export type EventarcSettings = Settings<EventarcProperties, "triggerName">;

const NAME_MAX = 40;
const defaults = { storageEvent: "finalized" } as const satisfies Omit<EventarcSettings, "triggerName">;

export const eventarcSettings = (p?: EventarcProperties): EventarcSettings => ({ ...defaults, ...overridesOf(p) });

export const eventarcBlock = defineGoogleBlock<EventarcProperties, EventarcSettings>()({
  kind: "eventarc",
  provider: "gcp",
  spec: {
    label: "Eventarc",
    tech: "event trigger",
    terraformType: "google_eventarc_trigger",
    description: "Routes events from Pub/Sub or Cloud Storage to the services connected to it.",
    category: "messaging",
  },
  defaults,
  settings: eventarcSettings,
  nameField: "triggerName",
  derivedName: { max: NAME_MAX },
  fields: {
    triggerName: derivedGoogleName("the trigger"),
    storageEvent: { type: "enum", hint: "Object event it listens to in a connected Cloud Storage bucket.", values: EVENTARC_STORAGE_EVENTS, default: defaults.storageEvent },
  },
  parse: (i) => compact<EventarcProperties>({ kind: "eventarc", triggerName: text(i, "triggerName"), storageEvent: choice(i, "storageEvent", EVENTARC_STORAGE_EVENTS) }),
  validate: (p, errors) => {
    checkName(errors, "triggerName", p.triggerName, lowerHyphenName(NAME_MAX));
    if (p.storageEvent !== undefined && !EVENTARC_STORAGE_EVENTS.includes(p.storageEvent)) errors.storageEvent = "Unsupported event.";
  },
  handoff: "config",
  wiring: { targets: { cloudRun: "eventarcTarget", cloudFunctions: "eventarcTarget", workflows: "eventarcTarget" } },
});
