import { useCallback, useState, type ReactElement, type ReactNode } from "react";
import { BLOCKS, blockNameError, defaultBlockLabel, hasOverrides, type BlockProperties } from "@bifrost/shared";
import type { BlockFlowNode } from "../diagram/flow-types";
import { BlockIcon } from "../canvas/icons";
import { TextField } from "./fields";
import { BLOCK_FORMS, type BlockContext } from "./kinds";
import { RotateCcw, X } from "lucide-react";
import "./inspector.css";

interface Props {
  node: BlockFlowNode;
  context: BlockContext;
  onRename: (name: string | undefined) => void;
  onPropertiesChange: (properties: BlockProperties | undefined) => void;
  onClose: () => void;
  extra?: ReactNode;
}

function KindForm({ node, context, onPropertiesChange }: Pick<Props, "node" | "context" | "onPropertiesChange">): ReactElement {
  const Form = BLOCK_FORMS[node.data.kind];
  return <Form properties={node.data.properties} context={context} onCommit={onPropertiesChange} />;
}

export function BlockInspector({ node, context, onRename, onPropertiesChange, onClose, extra }: Props): ReactElement {
  const spec = BLOCKS[node.data.kind];
  const fallback = defaultBlockLabel(node.data);
  const savedName = node.data.name ?? "";
  const [nameDraft, setNameDraft] = useState(savedName);
  const nameError = blockNameError(nameDraft);
  const shownName = nameError || nameDraft.trim() === savedName.trim() ? nameDraft : savedName;
  const [formVersion, setFormVersion] = useState(0);
  const customized = hasOverrides(node.data.properties);

  const closeOnEscape = useCallback(
    (panel: HTMLElement | null) => {
      if (!panel) return;
      const onKeyDown = (e: KeyboardEvent): void => {
        if (e.key !== "Escape" || document.querySelector('[role="dialog"][aria-modal="true"]')) return;
        onClose();
      };
      window.addEventListener("keydown", onKeyDown);
      return () => window.removeEventListener("keydown", onKeyDown);
    },
    [onClose],
  );

  const reset = (): void => {
    onPropertiesChange(undefined);
    setFormVersion((v) => v + 1);
  };

  return (
    <aside
      className="insp-panel"
      aria-label={`${spec.label} properties`}
      data-testid="block-inspector"
      data-kind={node.data.kind}
      ref={closeOnEscape}
    >
      <header className="insp-head">
        <BlockIcon kind={node.data.kind} size={30} />
        <div className="insp-head-text">
          <div className="insp-title">{node.data.name?.trim() || fallback}</div>
          {(node.data.name?.trim() || fallback !== spec.label) && <div className="insp-sub">{spec.label}</div>}
        </div>
        {customized && (
          <button className="icon-btn" onClick={reset} aria-label="Reset to defaults" title="Reset" data-testid="inspector-reset">
            <RotateCcw size={14} />
          </button>
        )}
        <button className="icon-btn" onClick={onClose} aria-label="Close properties" title="Close" data-testid="inspector-close">
          <X size={14} />
        </button>
      </header>
      <div className="insp-body">
        <TextField
          label="Block name"
          value={shownName}
          placeholder={fallback}
          error={nameError ?? undefined}
          testId="prop-blockName"
          onChange={(value) => {
            setNameDraft(value);
            if (blockNameError(value)) return;
            const trimmed = value.trim();
            onRename(trimmed && trimmed !== fallback ? trimmed : undefined);
          }}
        />
        <KindForm key={`${node.id}:${formVersion}`} node={node} context={context} onPropertiesChange={onPropertiesChange} />
        {extra}
      </div>
    </aside>
  );
}
