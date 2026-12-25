import { memo, useEffect, useState, type ReactElement } from "react";
import { Handle, Position, useReactFlow, type NodeProps } from "@xyflow/react";
import { BLOCK_NAME_MAX, BLOCKS, blockNameError } from "@bifrost/shared";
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
  const [editing, setEditing] = useState(false);
  const name = data.name?.trim() || spec.label;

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
          title={selected ? "Clic, Enter o F2 para renombrar" : "Selecciona el bloque y haz clic en el nombre para renombrar"}
          onCommit={(v) => updateNodeData(id, { name: v === spec.label ? undefined : v })}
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
