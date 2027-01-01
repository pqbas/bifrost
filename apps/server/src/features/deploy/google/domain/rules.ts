import type { Deployment, GcpIdentity, GcpTarget } from "@bifrost/shared";
import { Conflict } from "../../../../shared/errors.js";
import type { CloudRules } from "../../domain/cloud-rules.js";
import { hasResourcesIn } from "../../domain/deployment.js";

export const GCP_REQUIRED = "gcp must be the confirmed {account, project, region}";

export function ensureGoogleTargetCanChange(deployment: Deployment | null, target: GcpTarget | null): void {
  const current = hasResourcesIn(deployment, "gcp") ? deployment.gcp : null;
  if (current && (current.project !== target?.project || current.region !== target.region))
    throw new Conflict(`There are resources deployed in ${current.project} (${current.region}). Destroy them before changing the Google Cloud project or region.`);
}

const googleTarget = ({ account, project, region }: GcpIdentity): string => `${account}, ${project}, ${region}`;

export function ensureConfirmedGoogle(confirmed: GcpIdentity, current: GcpIdentity): void {
  if (googleTarget(confirmed) !== googleTarget(current))
    throw new Conflict(`You confirmed ${googleTarget(confirmed)}, but the current target is ${googleTarget(current)}. Review it and confirm again.`);
}

export const googleRules: CloudRules<"gcp"> = {
  confirmation: { given: ({ gcp }) => gcp !== undefined, required: GCP_REQUIRED },
  ensureTargetCanChange: (deployment, { gcp }) => ensureGoogleTargetCanChange(deployment, gcp),
  footprint: (deployment, settings) => {
    const target = deployment?.gcp ?? settings?.gcp;
    return { gcp: target ? { project: target.project, region: target.region } : null };
  },
  targetOf: ({ gcp }) => (gcp ? { project: gcp.project, region: gcp.region } : null),
};
