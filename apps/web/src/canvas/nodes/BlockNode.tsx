import { memo, useEffect, useState, type ReactElement } from "react";
import { Handle, Position, useReactFlow, type NodeProps } from "@xyflow/react";
import { BLOCK_NAME_MAX, BLOCKS, blockNameError, defaultBlockLabel, SYNC_TEXT } from "@bifrost/shared";
import { useBlockSync } from "../../deploy/block-sync";
import type { BlockFlowNode } from "../../diagram/flow-types";
import { EditableText } from "../EditableText";
import { BlockIcon } from "../icons";

/** Every side can start or end a wire (the canvas runs in loose mode). */
const SIDES = [
  { id: "t", position: Position.Top },
  { id: "r", position: Position.Right },
  { id: "b", position: Position.Bottom },
  { id: "l", position: Position.Left },
] as const;

const RENAME_KEYS = new Set(["Enter", "F2"]);

function isTypingTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
}

function BlockNodeView({ id, data, selected }: NodeProps<BlockFlowNode>): ReactElement {
  const spec = BLOCKS[data.kind];
  const { updateNodeData, getNodes } = useReactFlow();
  const sync = useBlockSync(id);
  const [editing, setEditing] = useState(false);
  const fallback = defaultBlockLabel(data);
  const name = data.name?.trim() || fallback;

  useEffect(() => {
    if (!selected || editing) return;
    const onKeyDown = (e: KeyboardEvent): void => {
      if (!RENAME_KEYS.has(e.key) || isTypingTarget(e.target)) return;
      if (getNodes().filter((n) => n.selected).length !== 1) return;
      e.preventDefault();
      setEditing(true);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selected, editing, getNodes]);

  return (
    <div className={`block${selected ? " selected" : ""}`} data-kind={data.kind}>
      <div className="block-icon">
        <BlockIcon kind={data.kind} size={44} />
      </div>
      {sync ? <span className="block-sync" role="img" aria-label={SYNC_TEXT[sync]} title={SYNC_TEXT[sync]} data-testid="block-sync" data-sync-state={sync} /> : null}
      <div className="block-caption">
      <span className="block-label" onClick={() => selected && setEditing(true)}>
        <EditableText
          className="block-name"
          value={name}
          editing={editing}
          onEditingChange={setEditing}
          revertOnEmpty
          startOnDoubleClick={false}
          validate={blockNameError}
          maxLength={BLOCK_NAME_MAX}
          onCommit={(v) => updateNodeData(id, { name: v === fallback ? undefined : v })}
        />
      </span>
      <span className="block-tech">{spec.tech}</span>
      </div>
      {SIDES.map((s) => (
        <Handle key={s.id} id={s.id} type="source" position={s.position} className={`h h-${s.id}`} />
      ))}
    </div>
  );
}

export const BlockNode = memo(BlockNodeView);
