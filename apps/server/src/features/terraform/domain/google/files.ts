import type { Chunk, NamedNode, Topology } from "../model.js";
import { apiChunks, googleApis } from "./apis.js";
import { buildChunks, usesGoogleBuild } from "./build.js";
import { googleBindings, hasServiceAccount, iamChunks, usesProjectRoles } from "./iam.js";

export interface GoogleChunks {
  apis: Chunk[];
  build: Chunk[];
  iam: Chunk[];
}

/** The parts of a Google Cloud project that belong to several blocks or to none. */
export function googleChunks(t: Topology, nodes: readonly NamedNode[]): GoogleChunks {
  const bindings = googleBindings(t, nodes);
  const building = usesGoogleBuild(nodes);
  const apis = googleApis(t, nodes, {
    serviceAccounts: building || nodes.some((n) => hasServiceAccount(t, n)),
    projectRoles: building || usesProjectRoles(bindings),
  });
  return { apis: apiChunks(apis, nodes), build: buildChunks(t, nodes), iam: iamChunks(t, bindings) };
}
