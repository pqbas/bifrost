import { cloudOfKind, DEFAULT_AWS_REGION, DEFAULT_PROVIDER, projectSlug, settingsOf, SUGGESTED_GCP_REGION, type CloudProvider, type EnvVar } from "@bifrost/shared";
import { handoffConnection, serverBlock } from "#server/blocks/registry.js";
import { accessGrant } from "#server/features/terraform/domain/access.js";
import type { Connection, NamedNode, Topology } from "#server/features/terraform/domain/model.js";
import { incoming, outgoing, title } from "#server/features/terraform/domain/topology.js";
import { SAMPLE_ACCOUNT, type AwsTriggerKind } from "./aws/context.js";
import { CLOUD_DOCS } from "./clouds.js";
import type { GoogleTriggerKind } from "./google/context.js";
import type { DeployTarget } from "./model.js";

export { title } from "#server/features/terraform/domain/topology.js";

export interface Place {
  project: string;
  region: string;
  regionKnown: boolean;
  account: string;
  accountKnown: boolean;
  gcpRegion: string;
  gcpRegionKnown: boolean;
}

export function placeOf(projectName: string, target: DeployTarget): Place {
  return {
    project: projectSlug(projectName),
    region: target.region ?? DEFAULT_AWS_REGION,
    regionKnown: target.region !== null,
    account: target.account ?? SAMPLE_ACCOUNT,
    accountKnown: target.account !== null,
    gcpRegion: target.gcpRegion ?? SUGGESTED_GCP_REGION,
    gcpRegionKnown: !!target.gcpRegion,
  };
}

export const physical = (n: NamedNode, place: Place): string =>
  serverBlock(n.kind).handoff.physicalName(n) ?? n.resourceName.replace("${var.project}", place.project);

export const cloudOfBlock = (t: Topology, n: NamedNode): CloudProvider => serverBlock(n.kind).handoff.cloud(t, n);

export interface EnvVarFact {
  key: string;
  meaning: string;
  example: string;
  target: NamedNode | null;
}

function envMeaning(key: string, to: NamedNode, place: Place): { meaning: string; example: string } {
  const suffix = key.slice(to.envPrefix.length + 1);
  const describe = serverBlock(to.kind).handoff.env()[suffix];
  return describe ? describe(to, place) : { meaning: `Value of ${title(to)}`, example: "" };
}

export function wiredEnv(t: Topology, n: NamedNode, place: Place): EnvVarFact[] {
  return outgoing(t, n, "access").flatMap((c) =>
    accessGrant(c).env.map(([key]) => ({ key, ...envMeaning(key, c.to, place), target: c.to })),
  );
}

function manualVariables(n: NamedNode): readonly EnvVar[] {
  const own = settingsOf(n.kind, n.node.properties);
  return "environment" in own ? own.environment : [];
}

export function manualEnv(n: NamedNode, wired: readonly EnvVarFact[]): EnvVarFact[] {
  const taken = new Set(wired.map((e) => e.key));
  return manualVariables(n)
    .filter((v) => !taken.has(v.key))
    .map((v) => ({ key: v.key, meaning: "Manual variable set in the block properties", example: v.value, target: null }));
}

export interface PermissionFact {
  sid: string;
  actions: string[];
  on: string;
}

export function accessPermissions(t: Topology, n: NamedNode): PermissionFact[] {
  const { permissions } = CLOUD_DOCS[cloudOfKind(n.kind) ?? DEFAULT_PROVIDER];
  return outgoing(t, n, "access").flatMap((c) => permissions(accessGrant(c), title(c.to)));
}

export type TriggerKind = AwsTriggerKind | GoogleTriggerKind;

export interface TriggerFact {
  kind: TriggerKind;
  from: NamedNode;
  connection: Connection;
}

function triggerKind(c: Connection): TriggerKind | null {
  if (c.kind === "access") return serverBlock(c.to.kind).handoff.accessTrigger;
  return handoffConnection(c.kind).trigger(c);
}

export function triggersOf(t: Topology, n: NamedNode): TriggerFact[] {
  return incoming(t, n).flatMap((c) => {
    const kind = triggerKind(c);
    return kind ? [{ kind, from: c.from, connection: c }] : [];
  });
}

export const triggerKinds = (triggers: readonly TriggerFact[]): TriggerKind[] => [...new Set(triggers.map((tr) => tr.kind))];
