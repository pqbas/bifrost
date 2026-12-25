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

function statusOf(block: HandoffBlock): { text: string; className: string } {
  if (block.mode === "config") return { text: "Decisiones pendientes", className: "hf-chip" };
  if (block.placeholder) return { text: "Código provisional", className: "hf-chip" };
  return { text: "Código propio", className: "hf-chip solid" };
}

export function HandoffSection({ projectId, block, loading }: Props): ReactElement | null {
  const [showDoc, setShowDoc] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  if (!block) return loading ? <section className="insp-section hf-section"><p className="insp-note">Preparando la entrega…</p></section> : null;
  const status = statusOf(block);
  const open = (): void => {
    setNote(null);
    openHandoffFolder(projectId, block.nodeId).then(
      () => setNote("Carpeta abierta en el sistema."),
      () => setNote("No se pudo abrir la carpeta. Copia la ruta."),
    );
  };
  const copy = (): void => {
    navigator.clipboard.writeText(block.folder).then(
      () => setNote("Ruta copiada."),
      () => setNote("No se pudo copiar la ruta."),
    );
  };
  return (
    <section className="insp-section hf-section" data-testid="handoff-section" data-mode={block.mode} data-placeholder={block.placeholder ? "true" : "false"}>
      <div className="hf-head">
        <h3>{block.mode === "code" ? "Código" : "Entrega"}</h3>
        <span className={status.className} data-testid="handoff-status">
          {status.text}
        </span>
      </div>
      <p className="insp-note">{block.summary}</p>
      <div className="hf-folder">
        <code className="hf-path" title={block.folder} data-testid="handoff-folder">
          {block.relativeFolder}/
        </code>
        <div className="hf-actions">
          <button type="button" className="btn hf-btn" onClick={open} data-testid="handoff-open">
            Abrir carpeta
          </button>
          <button type="button" className="btn hf-btn" onClick={copy}>
            Copiar ruta
          </button>
        </div>
      </div>
      {note && <p className="insp-note" role="status">{note}</p>}
      {block.files.length > 0 && (
        <ul className="hf-files" aria-label="Archivos de la carpeta">
          {block.files.map((f) => (
            <li key={f} className={f === block.entryFile ? "entry" : undefined}>
              {f}
            </li>
          ))}
        </ul>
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
