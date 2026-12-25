import { useState, type ReactElement } from "react";
import type { HandoffBlock } from "@bifrost/shared";
import { openHandoffFolder } from "./api";
import { Markdown } from "./Markdown";
import "./handoff.css";

interface Props {
  projectId: string;
  block: HandoffBlock | undefined;
  loading: boolean;
}

export function HandoffSection({ projectId, block, loading }: Props): ReactElement | null {
  const [showDoc, setShowDoc] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!block) return loading ? <section className="insp-section hf-section"><p className="insp-note">Preparando la entrega…</p></section> : null;
  const open = (): void => {
    setFailed(false);
    openHandoffFolder(projectId, block.nodeId).catch(() => setFailed(true));
  };
  return (
    <section className="insp-section hf-section" data-testid="handoff-section" data-mode={block.mode} data-placeholder={block.placeholder ? "true" : "false"}>
      <h3>{block.mode === "code" ? "Código" : "Entrega"}</h3>
      <div className="hf-folder">
        <code className="hf-path" title={block.folder} data-testid="handoff-folder">
          {block.relativeFolder}/
        </code>
        <button type="button" className="btn hf-btn" onClick={open} data-testid="handoff-open">
          Abrir carpeta
        </button>
      </div>
      {failed && (
        <p className="insp-note" role="alert">
          No se pudo abrir la carpeta.
        </p>
      )}
      <button type="button" className="link-btn hf-toggle" onClick={() => setShowDoc((s) => !s)} aria-expanded={showDoc} data-testid="handoff-doc-toggle">
        {showDoc ? "Ocultar HANDOFF.md" : "Ver HANDOFF.md"}
      </button>
      {showDoc && (
        <div className="hf-doc" data-testid="handoff-doc">
          <Markdown text={block.doc} />
        </div>
      )}
    </section>
  );
}
