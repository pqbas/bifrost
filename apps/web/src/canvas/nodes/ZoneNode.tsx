import { memo, type ReactElement } from "react";
import { NodeResizer, useReactFlow, type NodeProps } from "@xyflow/react";
import type { ZoneFlowNode } from "../../diagram/flow-types";
import { EditableText } from "../EditableText";

/** Dotted rounded rectangle that marks where things run (account, VPC, stage). */
function ZoneNodeView({ id, data, selected }: NodeProps<ZoneFlowNode>): ReactElement {
  const { updateNodeData } = useReactFlow();
  return (
    <div className={`zone${selected ? " selected" : ""}`}>
      <NodeResizer isVisible={selected} minWidth={220} minHeight={160} lineClassName="zone-resize-line" handleClassName="zone-resize-handle" />
      <div className="zone-title">
        <EditableText value={data.title} placeholder="Zone" onCommit={(v) => updateNodeData(id, { title: v || "Zone" })} />
      </div>
    </div>
  );
}

export const ZoneNode = memo(ZoneNodeView);
