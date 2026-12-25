import { createContext, useContext } from "react";
import type { TerraformResponse } from "@bifrost/shared";

export type EdgeWarnings = ReadonlyMap<string, readonly string[]>;

const EMPTY: EdgeWarnings = new Map();

export const EdgeWarningsContext = createContext<EdgeWarnings>(EMPTY);

export const useEdgeWarnings = (edgeId: string): readonly string[] => useContext(EdgeWarningsContext).get(edgeId) ?? [];

export function edgeWarningsOf(result: TerraformResponse | null): EdgeWarnings {
  if (!result) return EMPTY;
  const map = new Map<string, string[]>();
  for (const w of result.warnings) {
    for (const id of w.edgeIds) map.set(id, [...(map.get(id) ?? []), w.message]);
  }
  return map;
}
