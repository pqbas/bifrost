import { isAdoptableType, type AdoptedResource, type CloudProvider } from "@bifrost/shared";
import { attr, block, comment, lit, raw, renderLines } from "#server/features/terraform/domain/hcl.js";
import { AWS_IMPORT_IDS } from "#server/features/deploy/aws/domain/adoptable.js";
import type { CloudPlaces } from "#server/features/deploy/check/domain/model.js";
import { GOOGLE_IMPORT_IDS } from "#server/features/deploy/google/domain/adoptable.js";
import type { StoredRun } from "#server/features/deploy/domain/ports.js";
import { placeOfRun } from "./places.js";

type ImportIds = { readonly [C in CloudProvider]: Readonly<Record<string, (name: string, place: CloudPlaces[C]) => string>> };

const IMPORT_IDS: ImportIds = { aws: AWS_IMPORT_IDS, gcp: GOOGLE_IMPORT_IDS };

export function importId<C extends CloudProvider>(cloud: C, { type, name }: { type: string; name: string }, place: CloudPlaces[C]): string {
  const idOf = isAdoptableType(type) ? IMPORT_IDS[cloud][type] : undefined;
  if (!idOf) throw new Error(`${type} can't be imported`);
  return idOf(name, place);
}

export function importFile(resources: readonly AdoptedResource[], run: StoredRun): string {
  const imports = resources.map(({ address, type, name, cloud }) => {
    const place = placeOfRun(cloud, run);
    if (name === null || !place) throw new Error(`${address} can't be imported`);
    return block("import", [], [attr("to", raw(address)), attr("id", lit(importId(cloud, { type, name }, place)))]);
  });
  return [...renderLines([comment("Written by Bifrost for this deploy run: resources that this project created and that were left outside the state."), ...imports]), ""].join("\n");
}
