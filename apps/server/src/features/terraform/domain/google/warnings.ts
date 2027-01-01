import type { BlockKind } from "@bifrost/shared";
import type { NamedNode, Topology } from "../model.js";
import { title } from "../topology.js";

const NEEDS_USE: ReadonlySet<BlockKind> = new Set(["firestore", "cloudSql", "memorystore", "cloudStorage", "pubsub", "workflows", "vertexAi", "externalService"]);

const isWired = (t: Topology, n: NamedNode): boolean => t.connections.some((c) => c.from === n || c.to === n);

export const notInUse = (t: Topology, n: NamedNode): string[] =>
  NEEDS_USE.has(n.kind) && !isWired(t, n) ? [`${title(n)}: no block uses it yet, so nothing is granted.`] : [];
