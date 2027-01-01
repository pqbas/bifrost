import { createContext, useContext } from "react";
import { blockMarks, SYNC_MARKS, type DeployStatusResponse, type Diagram, type SyncMark } from "@bifrost/shared";

export type BlockSyncMarks = ReadonlyMap<string, SyncMark>;

export interface SyncCount {
  mark: SyncMark;
  count: number;
}

const NO_MARKS: BlockSyncMarks = new Map();

export const BlockSyncContext = createContext<BlockSyncMarks>(NO_MARKS);

export const useBlockSync = (nodeId: string): SyncMark | undefined => useContext(BlockSyncContext).get(nodeId);

export function blockSyncMarks(status: DeployStatusResponse | null, diagram: Pick<Diagram, "nodes" | "edges"> | null): BlockSyncMarks {
  if (!status || !diagram) return NO_MARKS;
  const drawn = new Set(diagram.nodes.map((n) => n.id));
  const blocks = status.sync.blocks.filter((b) => drawn.has(b.nodeId));
  return blockMarks({ ...status.sync, blocks }, diagram, status.deployment?.resources ?? []);
}

export function countsToShow(marks: BlockSyncMarks): SyncCount[] {
  const all = [...marks.values()];
  return SYNC_MARKS.filter((mark) => mark !== "synced")
    .map((mark) => ({ mark, count: all.filter((m) => m === mark).length }))
    .filter(({ count }) => count > 0);
}
