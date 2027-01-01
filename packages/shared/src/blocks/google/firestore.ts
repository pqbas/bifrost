import { checkName, compact, lowerHyphenName, overridesOf, text } from "../fields.js";
import { derivedGoogleName } from "./names.js";
import { defineGoogleBlock } from "./contract.js";
import type { Settings } from "../kind.js";

export interface FirestoreProperties {
  kind: "firestore";
  databaseId?: string;
}

export type FirestoreSettings = Settings<FirestoreProperties, "databaseId">;

const NAME_MIN = 4;
const NAME_MAX = 63;

export const firestoreSettings = (p?: FirestoreProperties): FirestoreSettings => ({ ...overridesOf(p) });

export const firestoreBlock = defineGoogleBlock<FirestoreProperties, FirestoreSettings>()({
  kind: "firestore",
  provider: "gcp",
  spec: {
    label: "Firestore",
    tech: "document database",
    terraformType: "google_firestore_database",
    description: "Serverless document database, with its own database for this block.",
    category: "data",
  },
  settings: firestoreSettings,
  nameField: "databaseId",
  derivedName: { min: NAME_MIN, max: NAME_MAX },
  fields: { databaseId: derivedGoogleName("the database") },
  parse: (i) => compact<FirestoreProperties>({ kind: "firestore", databaseId: text(i, "databaseId") }),
  validate: (p, errors) => {
    checkName(errors, "databaseId", p.databaseId, (v) => (v.length < NAME_MIN ? `At least ${NAME_MIN} characters.` : lowerHyphenName(NAME_MAX)(v)));
  },
  handoff: "config",
  wiring: { targets: {} },
});
