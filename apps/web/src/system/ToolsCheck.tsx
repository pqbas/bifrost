import { useState, useSyncExternalStore, type ReactElement } from "react";
import { SYSTEM_API, type ToolsResponse, type ToolStatusResponse } from "@bifrost/shared";
import { Dialog } from "../projects/Dialog";
import "./system.css";
import { apiFetch } from "../http";

const DISMISSED_KEY = "bifrost.toolsCheck.dismissed";

interface ToolsState {
  tools: ToolsResponse | null;
  checking: boolean;
  dismissed: string | null;
}

let state: ToolsState = { tools: null, checking: false, dismissed: null };
let requested = false;
const listeners = new Set<() => void>();

function update(patch: Partial<ToolsState>): void {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}

const missingRequired = (tools: ToolStatusResponse[]): string =>
  tools
    .filter((t) => t.required && !t.found)
    .map((t) => t.id)
    .sort()
    .join(",");

function check(): void {
  update({ checking: true });
  void apiFetch(SYSTEM_API.tools, { cache: "no-store" })
    .then((res) => (res.ok ? (res.json() as Promise<ToolsResponse>) : null))
    .catch(() => null)
    .then((tools) => update({ checking: false, ...(tools ? { tools } : {}) }));
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (!requested) {
    requested = true;
    state = { ...state, dismissed: localStorage.getItem(DISMISSED_KEY) };
    check();
  }
  return () => listeners.delete(listener);
}

const snapshot = (): ToolsState => state;

function dismiss(missing: string): void {
  localStorage.setItem(DISMISSED_KEY, missing);
  update({ dismissed: missing });
}

function ToolRow({ tool }: { tool: ToolStatusResponse }): ReactElement {
  return (
    <li className="tools-row" data-testid={`tool-${tool.id}`} data-found={tool.found}>
      <div className="tools-head">
        <span className={tool.found ? "dot ok" : tool.required ? "dot danger" : "dot hollow"} aria-hidden="true" />
        <strong>{tool.label}</strong>
        <span className="tools-meta">{tool.found ? (tool.version ?? tool.path) : tool.required ? "No encontrado" : "No encontrado, es opcional"}</span>
      </div>
      <p className="dialog-hint">{tool.purpose}</p>
      {!tool.found && (
        <div className="tools-install">
          {tool.install.map((line) => (
            <code key={line}>{line}</code>
          ))}
        </div>
      )}
    </li>
  );
}

export function ToolsCheck(): ReactElement | null {
  const { tools, checking, dismissed } = useSyncExternalStore(subscribe, snapshot);
  const [closed, setClosed] = useState(false);
  if (!tools || closed) return null;
  const missing = missingRequired(tools.tools);
  if (missing === "" || dismissed === missing) return null;
  const later = (): void => {
    dismiss(missing);
    setClosed(true);
  };

  return (
    <Dialog title="Faltan herramientas para desplegar" wide onClose={later}>
      <div className="tools-check" data-testid="tools-check">
        <p className="dialog-text">
          Puedes diseñar sin ellas, pero para desplegar en AWS Bifrost usa programas instalados en tu computadora. Instala los que faltan en una terminal y presiona Revisar de nuevo.
        </p>
        <ul className="tools-list">
          {tools.tools.map((tool) => (
            <ToolRow key={tool.id} tool={tool} />
          ))}
        </ul>
      </div>
      <div className="dialog-actions">
        <button type="button" className="btn" onClick={later}>
          Ahora no
        </button>
        <button type="button" className="btn primary" onClick={check} disabled={checking}>
          {checking ? "Revisando…" : "Revisar de nuevo"}
        </button>
      </div>
    </Dialog>
  );
}
