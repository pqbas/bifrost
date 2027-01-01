import type { PropertyField } from "../kind.js";

export const derivedName = (what: string): PropertyField => ({ type: "string", hint: `Physical name of ${what} in AWS. If empty, it's derived from the project and block names.` });
