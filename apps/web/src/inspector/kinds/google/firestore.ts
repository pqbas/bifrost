import { name } from "../spec-form";
import { googleSpecInspector } from "./contract";

export const firestoreInspector = googleSpecInspector("firestore", { sections: [{ title: "Database", fields: [name("databaseId", "Database ID")] }] });
