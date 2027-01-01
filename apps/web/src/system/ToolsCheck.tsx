import { useEffect, useState, useSyncExternalStore, type ReactElement } from "react";
import { SYSTEM_API, installStepText, type ToolsResponse, type ToolStatusResponse } from "@bifrost/shared";
import { Dialog } from "../projects/Dialog";
import "./system.css";
import { NoticeSlot } from "../notices/Notices";
import { clearNotice, noticeId, showNotice } from "../notices/store";
import { readLocal, writeLocal } from "../storage";
import { requestTools } from "./tools-request";

const DISMISSED_KEY = "bifrost.toolsCheck.dismissed";

interface ToolsState {
  tools: ToolsResponse | null;
  /** Undefined until something is checked after leaving the last place. */
  place: string | null | undefined;
  checking: boolean;
  dismissed: string | null;
}

let state: ToolsState = { tools: null, place: undefined, checking: false, dismissed: readLocal(DISMISSED_KEY) };
let latestCheck = 0;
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

/** Which tools are required depends on the clouds of the open project. */
function check(projectId: string | null): void {
  const id = ++latestCheck;
  update({ checking: true, place: projectId, ...(state.place === projectId ? {} : { tools: null }) });
  void requestTools(projectId ? SYSTEM_API.projectTools(projectId) : SYSTEM_API.tools, { cache: "no-store" }).then((tools) => {
    if (id !== latestCheck) return;
    update({ checking: false, ...(tools ? { tools } : {}) });
    const notice = noticeId("tools", projectId);
    if (tools) clearNotice(notice);
    else showNotice({ id: notice, projectId, message: "Couldn't check the installed tools.", retry: () => check(projectId) });
  });
}

export function forgetToolsCheck(): void {
  latestCheck++;
  const { place } = state;
  update({ tools: null, checking: false, place: undefined });
  if (place !== undefined) clearNotice(noticeId("tools", place));
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const snapshot = (): ToolsState => state;

function dismiss(missing: string): void {
  writeLocal(DISMISSED_KEY, missing);
  update({ dismissed: missing });
}

function ToolRow({ tool }: { tool: ToolStatusResponse }): ReactElement {
  return (
    <li className="tools-row" data-testid={`tool-${tool.id}`} data-found={tool.found}>
      <div className="tools-head">
        <span className={tool.found ? "dot ok" : tool.required ? "dot danger" : "dot hollow"} aria-hidden="true" />
        <strong>{tool.label}</strong>
        <span className="tools-meta">{tool.found ? (tool.version ?? tool.path) : tool.required ? "Not found" : "Not found, optional"}</span>
      </div>
      <p className="dialog-hint">{tool.purpose}</p>
      {!tool.found && (
        <div className="tools-install">
          {tool.install.map((step) => (
            <code key={step.command}>{installStepText(step)}</code>
          ))}
        </div>
      )}
    </li>
  );
}

/** Render it with `toolsCheckKey(projectId)` as `key`. */
export function ToolsCheck({ projectId }: { projectId: string | null }): ReactElement | null {
  const { tools, place, checking, dismissed } = useSyncExternalStore(subscribe, snapshot);
  const [closed, setClosed] = useState(false);
  useEffect(() => check(projectId), [projectId]);
  if (!tools || place !== projectId || closed) return null;
  const missing = missingRequired(tools.tools);
  if (missing === "" || dismissed === missing) return null;
  const later = (): void => {
    dismiss(missing);
    setClosed(true);
  };

  return (
    <Dialog title="Missing tools for deploying" wide onClose={later}>
      <div className="tools-check" data-testid="tools-check">
        <p className="dialog-text">
          You can design without them, but Bifrost deploys with programs installed on your computer. Install the missing ones in a terminal, then click Check again.
        </p>
        <ul className="tools-list">
          {tools.tools.map((tool) => (
            <ToolRow key={tool.id} tool={tool} />
          ))}
        </ul>
        <NoticeSlot id={noticeId("tools", projectId)} />
      </div>
      <div className="dialog-actions">
        <button type="button" className="btn" onClick={later}>
          Not now
        </button>
        <button type="button" className="btn primary" onClick={() => check(projectId)} disabled={checking}>
          {checking ? "Checking…" : "Check again"}
        </button>
      </div>
    </Dialog>
  );
}
