import { useEffect, useState, type ReactElement } from "react";
import { Check, Copy } from "lucide-react";
import type { AgentSetupResponse } from "@bifrost/shared";
import { Dialog } from "../projects/Dialog";
import { getAgentSetup } from "./api";
import { agentView, agoText, useAgentState, useNow, type AgentView } from "./store";

const COPIED_MS = 1600;

type Target = "code" | "desktop";

function CopyButton({ text, label, testId }: { text: string; label: string; testId: string }): ReactElement {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  useEffect(() => {
    if (state === "idle") return;
    const t = setTimeout(() => setState("idle"), COPIED_MS);
    return () => clearTimeout(t);
  }, [state]);
  const copy = (): void => {
    navigator.clipboard.writeText(text).then(
      () => setState("copied"),
      () => setState("failed"),
    );
  };
  return (
    <button type="button" className={`btn small${state === "copied" ? " on" : ""}`} onClick={copy} aria-label={label} data-testid={testId}>
      {state === "copied" ? <Check size={13} /> : <Copy size={13} />}
      {state === "copied" ? "Copiado" : state === "failed" ? "No se pudo copiar" : "Copiar"}
    </button>
  );
}

function Snippet({ text, label, testId, wrap = false }: { text: string; label: string; testId: string; wrap?: boolean }): ReactElement {
  return (
    <div className="mcp-snippet">
      <pre className={wrap ? "wrap" : undefined} data-testid={`${testId}-text`}>
        {text}
      </pre>
      <CopyButton text={text} label={label} testId={`${testId}-copy`} />
    </div>
  );
}

function StatusCard({ view }: { view: AgentView }): ReactElement {
  const action = view.lastAction;
  return (
    <section className="mcp-status" data-testid="mcp-status" data-connected={view.connected}>
      <div className="mcp-status-line">
        <span className={view.connected ? "dot ok" : "dot hollow"} aria-hidden="true" />
        {view.connected ? (
          <span>
            Conectado{view.client && <> con <code>{view.client}</code></>}
            {view.lastSeenAgoMs !== null && <span className="mcp-meta"> · activo {agoText(view.lastSeenAgoMs)}</span>}
          </span>
        ) : view.lastSeenAgoMs !== null ? (
          <span>
            Sin conexión<span className="mcp-meta"> · la IA se vio por última vez {agoText(view.lastSeenAgoMs)}</span>
          </span>
        ) : (
          <span>Ninguna IA conectada todavía</span>
        )}
      </div>
      {action ? (
        <p className="mcp-action" data-testid="mcp-last-action">
          <span className="mcp-meta">Última acción:</span> {action.summary}
          {action.projectName && (
            <>
              {" "}en <strong>{action.projectName}</strong>
            </>
          )}
          <span className="mcp-meta">, {agoText(action.agoMs)}</span>
        </p>
      ) : (
        !view.connected && <p className="mcp-action mcp-meta">Copia la configuración en Claude y abre una sesión nueva. Aquí verás cuando se conecte.</p>
      )}
    </section>
  );
}

function SetupBody({ setup }: { setup: AgentSetupResponse }): ReactElement {
  const [target, setTarget] = useState<Target>("code");
  return (
    <>
      {!setup.entryFound && (
        <p className="mcp-warn" role="alert">
          No encontré el servidor MCP en <code>{setup.entryPath}</code>.{" "}
          {setup.autoStart ? "Cierra Bifrost y vuelve a abrirlo para reinstalarlo." : <>Revisa que la carpeta <code>apps/mcp</code> exista en esta instalación.</>}
        </p>
      )}
      <div className="mcp-tabs" role="tablist" aria-label="Aplicación de Claude">
        <button type="button" role="tab" aria-selected={target === "code"} className={target === "code" ? "active" : undefined} onClick={() => setTarget("code")} data-testid="mcp-tab-code">
          Claude Code
        </button>
        <button type="button" role="tab" aria-selected={target === "desktop"} className={target === "desktop" ? "active" : undefined} onClick={() => setTarget("desktop")} data-testid="mcp-tab-desktop">
          Claude Desktop
        </button>
      </div>
      {target === "code" ? (
        <div className="mcp-step" role="tabpanel" key={target}>
          <p className="dialog-hint">Ejecuta este comando en una terminal. Queda disponible en todos tus proyectos, no solo en esta carpeta.</p>
          <Snippet text={setup.claudeCode.command} label="Copiar el comando de Claude Code" testId="mcp-claude-code" wrap />
          <p className="dialog-hint">
            Si ya lo habías agregado, ejecuta antes <code>claude mcp remove {setup.serverName} -s user</code>. Luego abre una sesión nueva de Claude Code.
          </p>
        </div>
      ) : (
        <div className="mcp-step" role="tabpanel" key={target}>
          <p className="dialog-hint">
            {setup.claudeDesktop.configPath ? (
              <>
                Agrega esto a <code>{setup.claudeDesktop.configPath}</code> y reinicia Claude Desktop. Si el archivo ya tiene <code>mcpServers</code>, agrega solo la entrada{" "}
                <code>{setup.serverName}</code>.
              </>
            ) : (
              <>Claude Desktop existe para macOS y Windows. En esos sistemas agrega esto a su archivo claude_desktop_config.json y reinícialo.</>
            )}
          </p>
          <Snippet text={setup.claudeDesktop.config} label="Copiar la configuración de Claude Desktop" testId="mcp-claude-desktop" />
          {setup.claudeDesktop.configPath && <Snippet text={setup.claudeDesktop.configPath} label="Copiar la ruta del archivo" testId="mcp-desktop-path" wrap />}
        </div>
      )}
      <div className="mcp-step">
        <span className="field-label">Prueba con este mensaje</span>
        <Snippet text={setup.examplePrompt} label="Copiar el mensaje de ejemplo" testId="mcp-prompt" wrap />
      </div>
      <p className="dialog-hint mcp-note">
        La IA diseña el diagrama y lo ves cambiar en vivo. Desplegar en AWS siempre requiere que tú presiones Desplegar.{" "}
        {setup.autoStart ? "Si Bifrost está cerrado, Claude lo inicia en segundo plano." : "Bifrost debe seguir abierto mientras la IA trabaja."}
      </p>
    </>
  );
}

export function McpDialog({ onClose }: { onClose: () => void }): ReactElement {
  const view = agentView(useAgentState(), useNow());
  const [setup, setSetup] = useState<AgentSetupResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    getAgentSetup().then(
      (s) => alive && setSetup(s),
      (err: unknown) => alive && setError(err instanceof Error ? err.message : String(err)),
    );
    return () => {
      alive = false;
    };
  }, []);
  return (
    <Dialog title="Conectar una IA por MCP" wide onClose={onClose}>
      <div className="mcp-dialog" data-testid="mcp-dialog">
        <p className="dialog-text">Copia la configuración en Claude y pídele que diseñe tu arquitectura. Los bloques aparecen en el lienzo mientras trabaja.</p>
        <StatusCard view={view} />
        {setup ? <SetupBody setup={setup} /> : <p className="dialog-hint">{error ? `No se pudo leer la configuración (${error}). Revisa que Bifrost siga abierto.` : "Cargando configuración…"}</p>}
      </div>
      <div className="dialog-actions">
        <button type="button" className="btn" onClick={onClose}>
          Cerrar
        </button>
      </div>
    </Dialog>
  );
}
