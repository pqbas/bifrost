import type { Edge, Node } from "@xyflow/react";
import type { BlockKind, BlockProperties, CloudProvider } from "@bifrost/shared";

export type BlockNodeData = { kind: BlockKind; name?: string | undefined; properties?: BlockProperties | undefined };
export type ZoneNodeData = { title: string; provider?: CloudProvider | undefined };
export type WireEdgeData = { label?: string | undefined };

export type BlockFlowNode = Node<BlockNodeData, "block">;
export type ZoneFlowNode = Node<ZoneNodeData, "zone">;
export type FlowNode = BlockFlowNode | ZoneFlowNode;
export type FlowEdge = Edge<WireEdgeData, "wire">;

/** Drag-and-drop payload type used by the palette. */
export type PaletteItem = BlockKind | ZoneItem;
export type ZoneItem = "zone" | `zone-${CloudProvider}`;
