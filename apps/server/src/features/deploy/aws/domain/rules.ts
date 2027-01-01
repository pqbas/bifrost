import {
  cloudOfKind,
  cloudsOfDiagram,
  invalidConnections,
  maskAccount,
  type AwsTarget,
  type DeployRun,
  type Deployment,
  type Diagram,
} from "@bifrost/shared";
import { Conflict, InvalidInput } from "#server/shared/errors.js";
import type { CloudRules } from "#server/features/deploy/domain/cloud-rules.js";
import { hasResourcesIn } from "#server/features/deploy/domain/deployment.js";

export const ACCOUNT_REQUIRED = "account must be the confirmed 12-digit AWS account id";

export function ensureRegionCanChange(deployment: Deployment | null, settings: AwsTarget): void {
  if (hasResourcesIn(deployment, "aws") && deployment.region !== settings.region)
    throw new Conflict(`There are resources deployed in ${deployment.region}. Destroy them before changing the region.`);
}

/** Refused wires that only touch AWS. An external service counts as AWS while the diagram has no block of another cloud. */
function invalidAwsConnections(diagram: Diagram): ReturnType<typeof invalidConnections> {
  if (cloudsOfDiagram(diagram).every((cloud) => cloud === "aws")) return invalidConnections(diagram);
  const aws = new Set(diagram.nodes.filter((n) => cloudOfKind(n.kind) === "aws").map((n) => n.id));
  return invalidConnections(diagram).filter(({ edge }) => aws.has(edge.source) && aws.has(edge.target));
}

function ensureAwsWires(diagram: Diagram): void {
  const invalid = invalidAwsConnections(diagram);
  const first = invalid[0];
  if (!first) return;
  const problem =
    invalid.length === 1
      ? "a connection that does not exist in AWS. Fix or delete it"
      : `${invalid.length} connections that do not exist in AWS. Fix or delete them`;
  throw new InvalidInput(`Cannot deploy: the diagram has ${problem} on the canvas and deploy again. ${first.arrow}: ${first.reason}`);
}

export function ensureSameAccount(deployment: Deployment | null, account: string): void {
  if (hasResourcesIn(deployment, "aws") && deployment.account !== account)
    throw new Conflict(
      `The profile points to account ${maskAccount(account)}, but this project's resources are in account ${maskAccount(deployment.account)}. Choose a profile for that account.`,
    );
}

export function ensureConfirmedAccount(confirmed: string, account: string): void {
  if (confirmed !== account)
    throw new Conflict(`You confirmed account ${maskAccount(confirmed)}, but the profile now points to ${maskAccount(account)}. Deploy again to confirm.`);
}

export function ensureAccountUnchanged(run: DeployRun, account: string): void {
  if (run.account !== account)
    throw new Conflict(`The profile ${run.profile} now points to account ${maskAccount(account)}, not ${maskAccount(run.account)}. Deploy again.`);
}

export const awsRules: CloudRules<"aws"> = {
  confirmation: { given: ({ account }) => account !== undefined, required: ACCOUNT_REQUIRED },
  ensureWires: ensureAwsWires,
  ensureTargetCanChange: ensureRegionCanChange,
  footprint: (deployment, settings) => ({ region: deployment?.region || settings?.region || null }),
  targetOf: (run) => (run.clouds.includes("aws") ? { profile: run.profile, region: run.region } : null),
};
