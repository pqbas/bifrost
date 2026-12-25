import type { ReactElement } from "react";
import { Plug } from "lucide-react";
import { McpDialog } from "./McpDialog";
import { agentView, closeAgentDialog, openAgentDialog, useAgentState, useNow } from "./store";
import "./agent.css";

export function McpButton(): ReactElement {
  const state = useAgentState();
  const view = agentView(state, useNow());
  const title = view.connected ? `IA conectada por MCP${view.client ? ` (${view.client})` : ""}` : "Conectar una IA a Bifrost por MCP";
  return (
    <>
      <button type="button" className="btn ghost mcp-trigger" onClick={openAgentDialog} title={title} aria-label={title} data-testid="mcp-open" data-connected={view.connected}>
        <Plug size={14} />
        MCP
        <span className={view.connected ? "dot ok" : "dot hollow"} aria-hidden="true" />
      </button>
      {state.dialogOpen && <McpDialog onClose={closeAgentDialog} />}
    </>
  );
}
