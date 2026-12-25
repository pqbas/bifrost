import { useCallback, type DragEvent, type ReactElement } from "react";
import {
  Background,
  BackgroundVariant,
  ConnectionLineType,
  ConnectionMode,
  Controls,
  MarkerType,
  MiniMap,
  NodeToolbar,
  Position,
  ReactFlow,
  addEdge,
  useReactFlow,
  type Connection,
  type DefaultEdgeOptions,
  type EdgeTypes,
  type IsValidConnection,
  type NodeMouseHandler,
  type NodeTypes,
  type OnEdgesChange,
  type OnNodesChange,
} from "@xyflow/react";
import { isBlockKind } from "@bifrost/shared";
import { SlidersHorizontal } from "lucide-react";
import { DND_MIME, type FlowEdge, type FlowNode, type PaletteItem } from "../diagram/flow-types";
import { ZONE_Z } from "../diagram/mapping";
import { BlockNode } from "./nodes/BlockNode";
import { ZoneNode } from "./nodes/ZoneNode";
import { WireEdge } from "./edges/WireEdge";
import { ConnectionHint } from "./ConnectionHint";
import { connectionProblem } from "./connection-rules";
import "./canvas.css";

const nodeTypes: NodeTypes = { block: BlockNode, zone: ZoneNode };
const edgeTypes: EdgeTypes = { wire: WireEdge };
const WIRE = "var(--wire)";
const ACCENT = "var(--accent)";
const defaultEdgeOptions: DefaultEdgeOptions = {
  type: "wire",
  markerEnd: { type: MarkerType.ArrowClosed, color: WIRE, width: 14, height: 14 },
};
const minimapNodeClass = (node: FlowNode): string => (node.type === "zone" ? "mm-zone" : "mm-block");
/** Block footprint, used to center a dropped block under the cursor. */
const BLOCK_W = 44;
const BLOCK_H = 44;

interface Props {
  nodes: FlowNode[];
  edges: FlowEdge[];
  setNodes: (fn: (nodes: FlowNode[]) => FlowNode[]) => void;
  setEdges: (fn: (edges: FlowEdge[]) => FlowEdge[]) => void;
  onNodesChange: OnNodesChange<FlowNode>;
  onEdgesChange: OnEdgesChange<FlowEdge>;
  onOpenBlock: (id: string) => void;
  openBlockId: string | null;
}

export function makeNode(item: PaletteItem, center: { x: number; y: number }): FlowNode {
  const id = crypto.randomUUID();
  if (item === "zone") {
    return { id, type: "zone", position: { x: center.x - 240, y: center.y - 150 }, width: 480, height: 300, zIndex: ZONE_Z, data: { title: "Zona" } };
  }
  return { id, type: "block", position: { x: center.x - BLOCK_W / 2, y: center.y - BLOCK_H / 2 }, data: { kind: item } };
}

export function Canvas({ nodes, edges, setNodes, setEdges, onNodesChange, onEdgesChange, onOpenBlock, openBlockId }: Props): ReactElement {
  const { screenToFlowPosition } = useReactFlow<FlowNode, FlowEdge>();
  const selectedNodes = nodes.filter((n) => n.selected);
  const soleSelectedBlock = selectedNodes.length === 1 && selectedNodes[0]?.type === "block" ? selectedNodes[0] : null;

  const onNodeDoubleClick: NodeMouseHandler<FlowNode> = useCallback(
    (_event, node) => {
      if (node.type === "block") onOpenBlock(node.id);
    },
    [onOpenBlock],
  );

  const onConnect = useCallback(
    (c: Connection) => setEdges((eds) => addEdge<FlowEdge>({ ...c, id: crypto.randomUUID(), type: "wire", data: {} }, eds)),
    [setEdges],
  );

  const isValidConnection: IsValidConnection<FlowEdge> = useCallback(
    (c) => connectionProblem(nodes, edges, c.source, c.target) === null,
    [nodes, edges],
  );

  const onDragOver = useCallback((e: DragEvent) => {
    if (!e.dataTransfer.types.includes(DND_MIME)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
  }, []);

  const onDrop = useCallback(
    (e: DragEvent) => {
      const item = e.dataTransfer.getData(DND_MIME);
      if (item !== "zone" && !isBlockKind(item)) return;
      e.preventDefault();
      const at = screenToFlowPosition({ x: e.clientX, y: e.clientY });
      setNodes((ns) => [...ns, makeNode(item, at)]);
    },
    [screenToFlowPosition, setNodes],
  );

  return (
    <ReactFlow<FlowNode, FlowEdge>
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      defaultEdgeOptions={defaultEdgeOptions}
      onNodesChange={onNodesChange}
      onEdgesChange={onEdgesChange}
      onConnect={onConnect}
      onNodeDoubleClick={onNodeDoubleClick}
      zoomOnDoubleClick={false}
      isValidConnection={isValidConnection}
      connectionMode={ConnectionMode.Loose}
      connectionLineType={ConnectionLineType.SmoothStep}
      connectionLineStyle={{ stroke: ACCENT, strokeWidth: 1.5, strokeDasharray: "5 4" }}
      onDragOver={onDragOver}
      onDrop={onDrop}
      deleteKeyCode={["Backspace", "Delete"]}
      elevateNodesOnSelect={false}
      snapToGrid
      snapGrid={[10, 10]}
      minZoom={0.2}
      maxZoom={2.5}
      fitView
      fitViewOptions={{ padding: 0.3, maxZoom: 1 }}
    >
      <ConnectionHint nodes={nodes} edges={edges} />
      <Background variant={BackgroundVariant.Dots} gap={16} size={1.2} color="var(--canvas-dot)" />
      <Controls showInteractive={false} position="bottom-left" orientation="horizontal" />
      <MiniMap position="bottom-right" style={{ width: 168, height: 108 }} pannable zoomable nodeClassName={minimapNodeClass} nodeBorderRadius={4} maskColor="var(--minimap-mask)" ariaLabel="Minimapa del diagrama" />
      {soleSelectedBlock && soleSelectedBlock.id !== openBlockId && (
        <NodeToolbar nodeId={soleSelectedBlock.id} position={Position.Top} align="end" offset={2}>
          <button
            type="button"
            className="insp-toolbar-btn nodrag"
            aria-label="Propiedades"
            title="Propiedades (doble clic en el bloque)"
            onClick={() => onOpenBlock(soleSelectedBlock.id)}
            data-testid="open-properties"
          >
            <SlidersHorizontal size={13} />
          </button>
        </NodeToolbar>
      )}
    </ReactFlow>
  );
}
