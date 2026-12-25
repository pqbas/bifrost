import { projectSlug } from "@bifrost/shared";
import { handoffConnection, serverBlock } from "../../../blocks/registry.js";
import { accessGrant } from "../../terraform/domain/access.js";
import type { Value } from "../../terraform/domain/hcl.js";
import type { Connection, NamedNode, Topology } from "../../terraform/domain/model.js";
import { incoming, outgoing, settings, title } from "../../terraform/domain/topology.js";
import type { DeployTarget } from "./model.js";

export { title } from "../../terraform/domain/topology.js";

export const DEFAULT_REGION = "us-east-1";
export const SAMPLE_ACCOUNT = "123456789012";

export interface Place {
  project: string;
  region: string;
  regionKnown: boolean;
  account: string;
  accountKnown: boolean;
}

export function placeOf(projectName: string, target: DeployTarget): Place {
  return {
    project: projectSlug(projectName),
    region: target.region ?? DEFAULT_REGION,
    regionKnown: target.region !== null,
    account: target.account ?? SAMPLE_ACCOUNT,
    accountKnown: target.account !== null,
  };
}

export const physical = (n: NamedNode, place: Place): string => n.awsName.replace("${var.project}", place.project);

export const accountText = (place: Place): string => (place.accountKnown ? place.account : "<cuenta>");

export function arnOf(n: NamedNode, place: Place, account = accountText(place)): string {
  return serverBlock(n.kind).handoff.arn?.(physical(n, place), place, account) ?? "";
}

export interface EnvVarFact {
  key: string;
  meaning: string;
  example: string;
  target: NamedNode | null;
}

function envMeaning(key: string, to: NamedNode, place: Place): { meaning: string; example: string } {
  const suffix = key.slice(to.envPrefix.length + 1);
  const describe = serverBlock(to.kind).handoff.env?.[suffix];
  return describe ? describe(to, place) : { meaning: `Valor de ${title(to)}`, example: "" };
}

export function wiredEnv(t: Topology, n: NamedNode, place: Place): EnvVarFact[] {
  return outgoing(t, n, "access").flatMap((c) =>
    accessGrant(c).env.map(([key]) => ({ key, ...envMeaning(key, c.to, place), target: c.to })),
  );
}

export function manualEnv(n: NamedNode, wired: readonly EnvVarFact[]): EnvVarFact[] {
  if (n.kind !== "lambda") return [];
  const taken = new Set(wired.map((e) => e.key));
  return settings
    .lambda(n)
    .environment.filter((v) => !taken.has(v.key))
    .map((v) => ({ key: v.key, meaning: "Variable manual definida en las propiedades del bloque", example: v.value, target: null }));
}

export interface PermissionFact {
  sid: string;
  actions: string[];
  on: string;
}

function textOf(v: Value | undefined): string[] {
  if (!v) return [];
  if (v.k === "str" || v.k === "raw") return [v.v];
  if (v.k === "list") return v.items.flatMap(textOf);
  return [];
}

function entry(v: Value, key: string): Value | undefined {
  return v.k === "obj" ? v.entries.find(([k]) => k === key)?.[1] : undefined;
}

export function permissionFrom(statement: Value, on: string): PermissionFact {
  return { sid: textOf(entry(statement, "Sid"))[0] ?? "", actions: textOf(entry(statement, "Action")), on };
}

export function accessPermissions(t: Topology, n: NamedNode): PermissionFact[] {
  return outgoing(t, n, "access").flatMap((c) => accessGrant(c).statements.map((s) => permissionFrom(s, title(c.to))));
}

export type TriggerKind = "http" | "alb" | "sqs" | "sns" | "eventbridge" | "s3" | "sfn" | "invoke";

export interface TriggerFact {
  kind: TriggerKind;
  from: NamedNode;
  connection: Connection;
}

function triggerKind(c: Connection): TriggerKind | null {
  if (c.kind === "access") return serverBlock(c.to.kind).handoff.accessTrigger ?? null;
  return handoffConnection(c.kind).trigger(c);
}

export function triggersOf(t: Topology, n: NamedNode): TriggerFact[] {
  return incoming(t, n).flatMap((c) => {
    const kind = triggerKind(c);
    return kind ? [{ kind, from: c.from, connection: c }] : [];
  });
}

export const triggerKinds = (triggers: readonly TriggerFact[]): TriggerKind[] => [...new Set(triggers.map((tr) => tr.kind))];
