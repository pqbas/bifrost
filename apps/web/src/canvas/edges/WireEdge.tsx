import { memo, type ReactElement } from "react";
import { BaseEdge, EdgeLabelRenderer, getSmoothStepPath, useReactFlow, type EdgeProps } from "@xyflow/react";
import type { FlowEdge, FlowNode } from "../../diagram/flow-types";
import { Callout } from "../../design/Callout";
import { EditableText } from "../EditableText";
import { useEdgeWarnings } from "./edge-warnings";

/** Orthogonal black wire with an open chevron and an optional short verb. */
function WireEdgeView(props: EdgeProps<FlowEdge>): ReactElement {
  const { id, data, selected, markerEnd } = props;
  const { updateEdgeData, setEdges, setNodes } = useReactFlow<FlowNode, FlowEdge>();
  const [path, labelX, labelY] = getSmoothStepPath({ ...props, borderRadius: 4, offset: 24 });
  const label = data?.label ?? "";
  const warnings = useEdgeWarnings(id);
  const invalid = warnings.length > 0;
  const markerId = `wire-error-arrow-${id}`;
  const select = (): void => {
    setNodes((ns) => ns.map((n) => (n.selected ? { ...n, selected: false } : n)));
    setEdges((es) => es.map((e) => (e.selected === (e.id === id) ? e : { ...e, selected: e.id === id })));
  };
  return (
    <>
      {invalid && (
        <defs>
          <marker id={markerId} viewBox="-10 -10 20 20" markerWidth="18" markerHeight="18" markerUnits="strokeWidth" orient="auto-start-reverse" refX="0" refY="0">
            <polyline className="wire-error-arrow" points="-5,-4 0,0 -5,4" />
          </marker>
        </defs>
      )}
      <BaseEdge
        id={id}
        path={path}
        {...(invalid ? { markerEnd: `url(#${markerId})` } : markerEnd ? { markerEnd } : {})}
        className={`wire${selected ? " selected" : ""}${invalid ? " invalid" : ""}`}
        interactionWidth={18}
      />
      <EdgeLabelRenderer>
        <div
          className={`wire-label nodrag nopan${label ? "" : " empty"}${selected ? " selected" : ""}`}
          style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY - (invalid ? 26 : 0)}px)` }}
        >
          <EditableText value={label} placeholder="+ verbo" onCommit={(v) => updateEdgeData(id, v ? { label: v } : {}, { replace: true })} />
        </div>
        {invalid && (
          <div
            className={`wire-error nodrag nopan${selected ? " selected" : ""}`}
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
            data-testid={`edge-error-${id}`}
          >
            <button type="button" className="wire-error-badge" aria-label={`Invalid connection: ${warnings.join(" ")}`} onClick={select}>
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                <path d="M12 5v9" />
                <circle cx="12" cy="19" r="1.2" />
              </svg>
            </button>
            <Callout tone="error" stack className="popover wire-error-tip" role="tooltip">
              <strong className="callout-title">Invalid connection</strong>
              {warnings.map((w, i) => (
                <span key={i}>{w}</span>
              ))}
            </Callout>
          </div>
        )}
      </EdgeLabelRenderer>
    </>
  );
}

export const WireEdge = memo(WireEdgeView);
