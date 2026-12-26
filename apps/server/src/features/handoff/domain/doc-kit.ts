import { BLOCKS, CODE_DIR, type HandoffMode } from "@bifrost/shared";
import { handoffConnection } from "../../../blocks/registry.js";
import { accessGrant } from "../../terraform/domain/access.js";
import type { Connection, NamedNode, Topology } from "../../terraform/domain/model.js";
import { incoming, outgoing } from "../../terraform/domain/topology.js";
import { markdown, markdownCode } from "../../../shared/escape.js";
import { accessPermissions, arnOf, physical, title as plainTitle, type EnvVarFact, type PermissionFact, type Place } from "./context.js";

export interface DocInput {
  t: Topology;
  n: NamedNode;
  place: Place;
  slug: string;
  placeholder: boolean;
  entry: string | null;
}

export const GENERATED_NOTE =
  "> Bifrost generates this document from the diagram and rewrites it every time the diagram changes, so do not edit it here. The code in this folder is yours.";

export const code = markdownCode;
export const title = (n: NamedNode): string => markdown(plainTitle(n));
export const mdAccessPermissions = (t: Topology, n: NamedNode): PermissionFact[] => accessPermissions(t, n).map((p) => ({ ...p, on: markdown(p.on) }));
export const fence = (lang: string, body: string): string => `\`\`\`${lang}\n${body.replace(/\n$/, "")}\n\`\`\``;
export const bullet = (term: string, text: string): string => `- **${term}:** ${text}`;
export const todo = (text: string, done = false): string => `- [${done ? "x" : " "}] ${text}`;
export const sections = (...parts: Array<string | false | null | undefined>): string =>
  `${parts
    .filter((p): p is string => !!p)
    .map((p) => p.replace(/\n+$/, ""))
    .join("\n\n")}\n`;

export const folderOf = (slug: string): string => `${CODE_DIR}/${slug}/`;

function regionText(place: Place): string {
  return place.regionKnown ? code(place.region) : `${code(place.region)} by default, or the one you pick when deploying`;
}

export function header(input: DocInput, what: string): string {
  return sections(`# ${title(input.n)}`, GENERATED_NOTE, what);
}

export function identity(input: DocInput, extra: string[] = []): string {
  const { n, place } = input;
  const arn = arnOf(n, place);
  return [
    "## What it is",
    "",
    bullet("Service", `${BLOCKS[n.kind].label} (${BLOCKS[n.kind].tech})`),
    bullet("Physical name", code(physical(n, place))),
    ...(arn ? [bullet("ARN", code(arn))] : []),
    bullet("Region", regionText(place)),
    ...extra,
    bullet("Folder", code(folderOf(input.slug))),
  ].join("\n");
}

export function envTable(env: readonly EnvVarFact[]): string {
  if (!env.length) return "It has no environment variables. Draw an arrow from this block to a table, queue, bucket or other service and Bifrost creates the variable and the permission.";
  return [
    "| Variable | What it is | Example |",
    "| --- | --- | --- |",
    ...env.map((e) => `| ${code(e.key)} | ${markdown(e.meaning)} | ${e.example ? code(e.example).replace(/\|/g, "\\|") : ""} |`),
  ].join("\n");
}

export function permissionList(perms: readonly PermissionFact[]): string {
  if (!perms.length) return "Only the basic permissions of its role.";
  return perms.map((p) => bullet(p.sid, `${p.actions.map(code).join(", ")} on ${p.on}`)).join("\n");
}

export function connectionEffect(c: Connection): string {
  if (c.kind === "access") return `${title(c.from)} can use ${title(c.to)} (${accessGrant(c).env.map(([k]) => k).join(", ") || "IAM permissions"}).`;
  return handoffConnection(c.kind).effect(c);
}

export function connectedList(t: Topology, n: NamedNode, place: Place): string {
  const out = outgoing(t, n).map((c) => `- ${title(c.to)}, name ${code(physical(c.to, place))}. ${connectionEffect(c)}`);
  const inc = incoming(t, n).map((c) => `- ${title(c.from)}, name ${code(physical(c.from, place))}. ${connectionEffect(c)}`);
  const all = [...inc, ...out];
  return all.length ? all.join("\n") : "It has no connections in the diagram yet.";
}

export function statusLine(input: DocInput, mode: HandoffMode): string {
  if (mode === "config") return bullet("Status", "configuration block, no code of its own. Review the open decisions.");
  return bullet("Status", input.placeholder ? `placeholder code, ${code(input.entry ?? "")} is still the starter` : "the team's own code");
}
