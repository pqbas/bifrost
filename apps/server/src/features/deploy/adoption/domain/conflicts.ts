import type { RunDiagnostic } from "@bifrost/shared";

const ALREADY_EXISTS = /already ?exist|alreadyownedbyyou/i;

export const saysAlreadyExists = (text: string): boolean => ALREADY_EXISTS.test(text);
export const isAlreadyExists = ({ summary, detail }: Pick<RunDiagnostic, "summary" | "detail">): boolean => saysAlreadyExists(summary) || saysAlreadyExists(detail);

export interface FailedApply {
  diagnostics: readonly RunDiagnostic[];
  errorOutsideDiagnostics: string | null;
  creatable: ReadonlySet<string>;
  inState: ReadonlySet<string>;
}

export interface ClassifiedErrors {
  addresses: string[];
  firstConflict: string | null;
  firstOther: string | null;
}

export function classifyErrors({ diagnostics, errorOutsideDiagnostics, creatable, inState }: FailedApply): ClassifiedErrors {
  const addresses = new Set<string>();
  let firstConflict: string | null = null;
  let firstOther: string | null = null;
  for (const diagnostic of diagnostics) {
    if (diagnostic.severity !== "error") continue;
    const { address, summary, detail } = diagnostic;
    const text = summary || detail || "Terraform failed without saying why. Check the log.";
    if (address !== null && isAlreadyExists(diagnostic) && creatable.has(address) && !inState.has(address)) {
      addresses.add(address);
      firstConflict ??= text;
    } else firstOther ??= text;
  }
  return { addresses: [...addresses].sort(), firstConflict, firstOther: firstOther ?? errorOutsideDiagnostics };
}
