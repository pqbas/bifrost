import type { Value } from "./hcl.js";
import { accessGrant } from "./access.js";
import type { NamedNode, Topology } from "./model.js";
import { outgoing } from "./topology.js";

export const accessEnvironment = (t: Topology, n: NamedNode): Array<[string, Value]> => outgoing(t, n, "access").flatMap((c) => accessGrant(c).env);
