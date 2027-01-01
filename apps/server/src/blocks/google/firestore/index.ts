import type { GoogleServerBlock } from "#server/blocks/model.js";
import { firestoreHandoff } from "./handoff.js";
import { firestoreTerraform } from "./terraform.js";

export const firestoreServer: GoogleServerBlock<"firestore"> = { kind: "firestore", terraform: firestoreTerraform, handoff: firestoreHandoff };
