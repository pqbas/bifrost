import { serverBlock } from "../../../blocks/registry.js";
import type { NamedNode, Topology } from "../../terraform/domain/model.js";
import type { Place } from "./context.js";
import type { Starter } from "./model.js";

export const starterFor = (t: Topology, n: NamedNode, place: Place): Starter =>
  serverBlock(n.kind).handoff.starter?.(t, n, place) ?? { entry: null, files: [] };
