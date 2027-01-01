import { physical, title } from "#server/features/handoff/domain/context.js";
import { configDoc } from "../docs.js";
import type { DocInput } from "#server/features/handoff/domain/doc-kit.js";
import { GoogleBlockHandoff } from "../contract.js";
import type { EnvMeanings } from "#server/blocks/contract/handoff.js";

class FirestoreHandoff extends GoogleBlockHandoff {
  override readonly buildRank = 0;

  doc(input: DocInput): string {
    return configDoc(input, {
      what: "Document database. Its collections are created by the code, the first time it writes.",
      idle: "Nothing in the diagram uses it yet.",
      notes: ["Pass the database id to the client library. If you leave it out, the client looks for the database named (default).", "Destroying the project deletes this database with its data."],
      decisions: ["List the reads and writes the app needs, and design collections and documents from them", "Decide which queries need composite indexes", "Decide on backups and point-in-time recovery"],
    });
  }

  summary(): string {
    return "Collections and access patterns to define.";
  }

  override env(): EnvMeanings {
    return { DATABASE: (to, place) => ({ meaning: `Id of the database ${title(to)}`, example: physical(to, place) }) };
  }
}

export const firestoreHandoff = new FirestoreHandoff();
