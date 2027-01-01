import type { CloudProvider, DeploySettings, Deployment, Diagram, GcpIdentity } from "@bifrost/shared";
import type { DeployedFootprint } from "#server/features/projects/domain.js";
import type { CloudTargets, StoredRun } from "./ports.js";

/** What the person confirmed, one field per cloud. */
export interface Confirmation {
  account: string | undefined;
  gcp: GcpIdentity | undefined;
}

/** Rules of a deploy that each cloud supplies. */
export interface CloudRules<C extends CloudProvider = CloudProvider> {
  confirmation: {
    given(confirmation: Confirmation): boolean;
    /** Error when this cloud is a target and nobody confirmed it. */
    required: string;
  };
  ensureWires?(diagram: Diagram): void;
  ensureTargetCanChange(deployment: Deployment | null, settings: DeploySettings): void;
  footprint(deployment: Deployment | null, settings: DeploySettings | null): Partial<Pick<DeployedFootprint, "region" | "gcp">>;
  /** Target of a run in this cloud, or null when the run doesn't touch it. */
  targetOf(run: StoredRun): CloudTargets[C];
}
