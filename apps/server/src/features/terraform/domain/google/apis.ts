import { googleSide } from "../../../../blocks/google/side.js";
import { attr, block, bool, comment, str, type Item } from "../hcl.js";
import type { Chunk, NamedNode, Topology } from "../model.js";
import { GCP_PROJECT } from "./names.js";

const VERTEX_AI = "aiplatform";

const service = (api: string): Item =>
  block("resource", ["google_project_service", api], [attr("project", GCP_PROJECT), attr("service", str(`${api}.googleapis.com`)), attr("disable_on_destroy", bool(false))]);

export interface ApiNeeds {
  serviceAccounts: boolean;
  projectRoles: boolean;
}

export function googleApis(t: Topology, nodes: readonly NamedNode[], needs: ApiNeeds): string[] {
  const apis = nodes.flatMap((n) => googleSide(n.kind).terraform.apis(t, n));
  if (needs.serviceAccounts) apis.push("iam");
  if (needs.projectRoles) apis.push("cloudresourcemanager");
  return [...new Set(apis)].sort();
}

/** The Vertex AI API is the only resource of its blocks, so it lists them. The others belong to no block. */
export function apiChunks(apis: readonly string[], nodes: readonly NamedNode[]): Chunk[] {
  if (!apis.length) return [];
  const shared = apis.filter((a) => a !== VERTEX_AI);
  const vertex = nodes.filter((n) => n.kind === "vertexAi").map((n) => n.node.id);
  return [
    { items: [comment("Google APIs the diagram needs. Destroying leaves them on, because other things in the project may use them."), ...shared.map(service)], nodeIds: [], edgeIds: [] },
    ...(vertex.length ? [{ items: [service(VERTEX_AI)], nodeIds: vertex, edgeIds: [] }] : []),
  ];
}
