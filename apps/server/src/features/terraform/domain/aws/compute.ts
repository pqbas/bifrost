import { cloudOfKind } from "@bifrost/shared";
import type { Value } from "../hcl.js";
import { accessGrant } from "../access.js";
import type { NamedNode, Topology } from "../model.js";
import { incoming, outgoing, title } from "../topology.js";

export const accessStatements = (t: Topology, n: NamedNode): Value[] => outgoing(t, n, "access").flatMap((c) => accessGrant(c).statements ?? []);

export const grantedBy = (t: Topology, n: NamedNode): string =>
  incoming(t, n, "access")
    .filter((c) => cloudOfKind(c.from.kind) === "aws")
    .map((c) => c.from.label)
    .join(", ") || "nobody yet";

export const unusedAccessTarget = (t: Topology, n: NamedNode): string[] =>
  incoming(t, n, "access").length ? [] : [`${title(n)}: no Lambda, EC2 or Fargate points at it, so nothing is granted.`];
