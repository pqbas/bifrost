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
  "> Bifrost genera este documento a partir del diagrama y lo reescribe cada vez que el diagrama cambia, así que no lo edites aquí. El código de esta carpeta sí es tuyo.";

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
  return place.regionKnown ? code(place.region) : `${code(place.region)} por defecto, o la que elijas al desplegar`;
}

export function header(input: DocInput, what: string): string {
  return sections(`# ${title(input.n)}`, GENERATED_NOTE, what);
}

export function identity(input: DocInput, extra: string[] = []): string {
  const { n, place } = input;
  const arn = arnOf(n, place);
  return [
    "## Qué es",
    "",
    bullet("Servicio", `${BLOCKS[n.kind].label} (${BLOCKS[n.kind].tech})`),
    bullet("Nombre físico", code(physical(n, place))),
    ...(arn ? [bullet("ARN", code(arn))] : []),
    bullet("Región", regionText(place)),
    ...extra,
    bullet("Carpeta", code(folderOf(input.slug))),
  ].join("\n");
}

export function envTable(env: readonly EnvVarFact[]): string {
  if (!env.length) return "No tiene variables de entorno. Dibuja una flecha desde este bloque hacia una tabla, cola, bucket u otro servicio y Bifrost crea la variable y el permiso.";
  return [
    "| Variable | Qué es | Ejemplo |",
    "| --- | --- | --- |",
    ...env.map((e) => `| ${code(e.key)} | ${markdown(e.meaning)} | ${e.example ? code(e.example).replace(/\|/g, "\\|") : ""} |`),
  ].join("\n");
}

export function permissionList(perms: readonly PermissionFact[]): string {
  if (!perms.length) return "Solo los permisos básicos de su rol.";
  return perms.map((p) => bullet(p.sid, `${p.actions.map(code).join(", ")} sobre ${p.on}`)).join("\n");
}

export function connectionEffect(c: Connection): string {
  if (c.kind === "access") return `${title(c.from)} puede usar ${title(c.to)} (${accessGrant(c).env.map(([k]) => k).join(", ") || "permisos IAM"}).`;
  return handoffConnection(c.kind).effect(c);
}

export function connectedList(t: Topology, n: NamedNode, place: Place): string {
  const out = outgoing(t, n).map((c) => `- ${title(c.to)}, nombre ${code(physical(c.to, place))}. ${connectionEffect(c)}`);
  const inc = incoming(t, n).map((c) => `- ${title(c.from)}, nombre ${code(physical(c.from, place))}. ${connectionEffect(c)}`);
  const all = [...inc, ...out];
  return all.length ? all.join("\n") : "Todavía no tiene conexiones en el diagrama.";
}

export function statusLine(input: DocInput, mode: HandoffMode): string {
  if (mode === "config") return bullet("Estado", "bloque de configuración, sin código propio. Revisa las decisiones pendientes.");
  return bullet("Estado", input.placeholder ? `código provisional, ${code(input.entry ?? "")} sigue igual al punto de partida` : "código propio del equipo");
}
