import type { BlockKind } from "./blocks.js";
import type { Diagram, Position } from "./diagram.js";

export const DIAGRAM_WRITER_HEADER = "x-bifrost-writer";
export const DIAGRAM_BASE_REVISION_HEADER = "x-bifrost-base-revision";
export const DIAGRAM_EVENT = "diagram";
export const DIAGRAM_PING_EVENT = "ping";

export type PropertyInput = Record<string, unknown>;

export interface AddBlockChange {
  op: "addBlock";
  kind: BlockKind;
  name?: string;
  properties?: PropertyInput;
  position?: Position;
  near?: string;
}

export interface UpdateBlockChange {
  op: "updateBlock";
  block: string;
  name?: string;
  position?: Position;
  properties?: PropertyInput;
}

export interface RemoveBlockChange {
  op: "removeBlock";
  block: string;
}

export interface ConnectChange {
  op: "connect";
  from: string;
  to: string;
  label?: string;
}

export interface DisconnectChange {
  op: "disconnect";
  edge?: string;
  from?: string;
  to?: string;
}

export interface LayoutChange {
  op: "layout";
}

export type DiagramChange = AddBlockChange | UpdateBlockChange | RemoveBlockChange | ConnectChange | DisconnectChange | LayoutChange;
export type DiagramChangeOp = DiagramChange["op"];

export interface DiagramChangesRequest {
  changes: DiagramChange[];
}

export interface DiagramChangeResult {
  op: DiagramChangeOp;
  summary: string;
  blockId?: string;
  edgeId?: string;
}

export interface DiagramChangesResponse {
  diagram: Diagram;
  updatedAt: string;
  results: DiagramChangeResult[];
}

export interface DiagramEventData {
  diagram: Diagram;
  writer: string | null;
}
