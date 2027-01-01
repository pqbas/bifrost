import { BLOCK_DEFINITIONS, type BlockKind } from "./blocks.js";
import { checkConnection } from "./connections.js";
import type { DeployedResource, DeployKind } from "./deploy.js";
import type { Diagram } from "./diagram.js";
import { CLOUD_IDS, CLOUD_PROVIDERS, DEFAULT_PROVIDER, type CloudProvider } from "./providers.js";

type Wired = Pick<Diagram, "nodes" | "edges">;

/** Cloud of a block kind, or null when it belongs to none. */
export const cloudOfKind = (kind: BlockKind): CloudProvider | null => BLOCK_DEFINITIONS[kind].provider;

const inOrder = (clouds: ReadonlySet<CloudProvider>): CloudProvider[] => CLOUD_IDS.filter((c) => clouds.has(c));

const blockClouds = (diagram: Pick<Diagram, "nodes">): Set<CloudProvider> => new Set(diagram.nodes.flatMap((n) => cloudOfKind(n.kind) ?? []));

/** Clouds where each external service keeps its key, by node id: those of the compute wired to it. */
export function externalServiceClouds(diagram: Wired): Map<string, CloudProvider[]> {
  const [only, ...others] = blockClouds(diagram);
  const fallback = only && !others.length ? only : DEFAULT_PROVIDER;
  const byId = new Map(diagram.nodes.map((n) => [n.id, n]));
  const wired = new Map<string, Set<CloudProvider>>();
  for (const node of diagram.nodes) if (node.kind === "externalService") wired.set(node.id, new Set());
  for (const edge of diagram.edges) {
    const from = byId.get(edge.source);
    const to = byId.get(edge.target);
    const cloud = from && cloudOfKind(from.kind);
    if (from && to && cloud && checkConnection(from, to).ok) wired.get(to.id)?.add(cloud);
  }
  return new Map([...wired].map(([id, clouds]) => [id, clouds.size ? inOrder(clouds) : [fallback]]));
}

/** Clouds of the blocks of a diagram, `aws` first. Empty when it has no blocks. */
export function cloudsOfDiagram(diagram: Wired): CloudProvider[] {
  const clouds = blockClouds(diagram);
  for (const own of externalServiceClouds(diagram).values()) for (const cloud of own) clouds.add(cloud);
  return inOrder(clouds);
}

/** Cloud of a Terraform resource type, or null for helpers such as `random_password`. */
export function cloudOfResourceType(type: string): CloudProvider | null {
  return CLOUD_IDS.find((cloud) => type.startsWith(CLOUD_PROVIDERS[cloud].resourcePrefix)) ?? null;
}

export const cloudsOfResources = (resources: readonly Pick<DeployedResource, "type">[]): CloudProvider[] =>
  inOrder(new Set(resources.flatMap((r) => cloudOfResourceType(r.type) ?? [])));

/** Clouds a run touches: a destroy only where something is tracked, a deploy also where the diagram has blocks. */
export function runTargets(kind: DeployKind, diagram: Wired, resources: readonly Pick<DeployedResource, "type">[]): CloudProvider[] {
  const tracked = cloudsOfResources(resources);
  if (kind === "destroy") return tracked;
  const targets = inOrder(new Set([...cloudsOfDiagram(diagram), ...tracked]));
  return targets.length ? targets : [DEFAULT_PROVIDER];
}
