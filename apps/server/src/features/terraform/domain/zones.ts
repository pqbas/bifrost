import { BLOCKS, CLOUD_PROVIDERS, cloudOfKind, type CloudProvider, type DiagramZone, type TerraformWarning } from "@bifrost/shared";
import type { NamedNode } from "./model.js";

const isInside = ({ node }: NamedNode, zone: DiagramZone): boolean =>
  node.position.x >= zone.position.x &&
  node.position.x <= zone.position.x + zone.width &&
  node.position.y >= zone.position.y &&
  node.position.y <= zone.position.y + zone.height;

function strayZone(n: NamedNode, cloud: CloudProvider, zones: readonly DiagramZone[]): DiagramZone | undefined {
  const around = zones.filter((z) => z.provider && isInside(n, z));
  return around.some((z) => z.provider === cloud) ? undefined : around[0];
}

export function wrongZoneWarnings(nodes: readonly NamedNode[], zones: readonly DiagramZone[]): TerraformWarning[] {
  return nodes.flatMap((n) => {
    const cloud = cloudOfKind(n.kind);
    const zone = cloud && strayZone(n, cloud, zones);
    if (!cloud || !zone?.provider) return [];
    const message = `${BLOCKS[n.kind].label} "${n.label}" is a ${CLOUD_PROVIDERS[cloud].label} block inside the ${CLOUD_PROVIDERS[zone.provider].label} zone "${zone.title}".`;
    return [{ message, nodeIds: [n.node.id], edgeIds: [], blocksDeploy: false }];
  });
}
