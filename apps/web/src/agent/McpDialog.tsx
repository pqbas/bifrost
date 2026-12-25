import { useEffect, useState, type ReactElement } from "react";
import { Check, Copy } from "lucide-react";
import type { AgentSetupResponse } from "@bifrost/shared";
import { Dialog } from "../projects/Dialog";
import { getAgentSetup } from "./api";
import { agentView, useAgentState, useNow, type AgentView } from "./store";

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

function StatusLine({ view }: { view: AgentView }): ReactElement {
  return (
    <p className="mcp-status" data-testid="mcp-status" data-connected={view.connected}>
      <span className={view.connected ? "dot ok" : "dot hollow"} aria-hidden="true" />
      {view.connected ? (
        <span>
          Conectado{view.client && <> con <code>{view.client}</code></>}
        </span>
      ) : (
        <span>Sin conectar</span>
      )}
    </p>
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
          <Snippet text={setup.claudeCode.command} label="Copiar el comando de Claude Code" testId="mcp-claude-code" wrap />
        </div>
      ) : (
        <div className="mcp-step" role="tabpanel" key={target}>
          <p className="dialog-hint">
            Agrégalo a <code>{setup.claudeDesktop.configPath ?? "claude_desktop_config.json"}</code> y reinicia.
          </p>
          <Snippet text={setup.claudeDesktop.config} label="Copiar la configuración de Claude Desktop" testId="mcp-claude-desktop" />
        </div>
      )}
      <div className="mcp-step">
        <span className="field-label">Prueba con este mensaje</span>
        <Snippet text={setup.examplePrompt} label="Copiar el mensaje de ejemplo" testId="mcp-prompt" wrap />
      </div>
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
    <Dialog title="Conectar Claude" wide onClose={onClose}>
      <div className="mcp-dialog" data-testid="mcp-dialog">
        <StatusLine view={view} />
        {setup ? <SetupBody setup={setup} /> : <p className="dialog-hint">{error ? "No se pudo leer la configuración." : "Cargando…"}</p>}
      </div>
    </Dialog>
  );
}
