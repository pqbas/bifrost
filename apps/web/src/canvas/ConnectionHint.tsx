import type { ReactElement } from "react";
import { useConnection, useViewportStore } from "@xyflow/react";
import type { FlowEdge, FlowNode } from "../diagram/flow-types";
import { Callout } from "../design/Callout";
import { connectionProblem } from "./connection-rules";

interface Props {
  nodes: readonly FlowNode[];
  edges: readonly FlowEdge[];
}

const POINTER_GAP = 14;
const HINT_MAX_WIDTH = 300;

/** While a wire hovers a block it cannot connect to, shows why next to the pointer. */
export function ConnectionHint({ nodes, edges }: Props): ReactElement | null {
  const connection = useConnection<FlowNode>();
  const paneWidth = useViewportStore((s) => s.width);
  if (!connection.inProgress || connection.isValid !== false || !connection.toNode) return null;
  const problem = connectionProblem(nodes, edges, connection.fromNode.id, connection.toNode.id);
  if (!problem) return null;
  const { x, y } = connection.pointer;
  const flip = x + POINTER_GAP + HINT_MAX_WIDTH > paneWidth;
  const left = flip ? `calc(${x - POINTER_GAP}px - 100%)` : `${x + POINTER_GAP}px`;
  return (
    <Callout tone="error" className="popover conn-hint" role="tooltip" style={{ transform: `translate(${left}, ${y + POINTER_GAP}px)` }} data-testid="connection-hint">
      {problem}
    </Callout>
  );
}
