import { DIAGRAM_VERSION, type Diagram, type DiagramEdge, type DiagramNode } from "@bifrost/shared";

const node = (id: string, kind: DiagramNode["kind"], name?: string): DiagramNode => ({
  id,
  kind,
  position: { x: 0, y: 0 },
  ...(name ? { name } : {}),
});
const edge = (source: string, target: string): DiagramEdge => ({ id: `${source}-${target}`, source, target });

export function orderPipeline(): Diagram {
  return {
    version: DIAGRAM_VERSION,
    name: "Orders",
    nodes: [
      node("api", "apiGateway", "Public API"),
      node("web", "lambda", "Create order"),
      node("queue", "sqs", "Orders"),
      node("worker", "lambda", "Process order"),
      node("table", "dynamodb", "Orders table"),
    ],
    edges: [edge("api", "web"), edge("web", "queue"), edge("queue", "worker"), edge("worker", "table")],
    zones: [],
  };
}

export function emptyWorkspace(): Diagram {
  return { version: DIAGRAM_VERSION, name: "Untitled", nodes: [], edges: [], zones: [] };
}

export { node, edge };
