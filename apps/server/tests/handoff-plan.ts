import type { Diagram, DiagramNode } from "@bifrost/shared";
import { emptyManifest } from "../src/features/handoff/domain/model.js";
import { planHandoff, type HandoffPlan } from "../src/features/handoff/domain/sync.js";
import { emptyWorkspace } from "./fixtures.js";

export const withNodes = (nodes: Diagram["nodes"], edges: Diagram["edges"] = []): Diagram => ({ ...emptyWorkspace(), name: "Shop", nodes, edges });

export const withProps = (n: DiagramNode, properties: DiagramNode["properties"]): DiagramNode => ({ ...n, properties }) as DiagramNode;

export function plan(diagram: Diagram): HandoffPlan {
  return planHandoff({
    diagram,
    projectName: "Shop",
    snapshot: { projectFolder: "/p", codeFolder: "/p/code", manifest: emptyManifest(), folders: {}, target: { region: null, account: null } },
  });
}

export const pathsOf = (p: HandoffPlan): string[] => p.write.writes.map((w) => w.path).sort();

export function fileOf(p: HandoffPlan, path: string): string {
  const found = p.write.writes.find((w) => w.path === path);
  if (!found) throw new Error(`missing ${path}: ${pathsOf(p).join(", ")}`);
  return found.content;
}
