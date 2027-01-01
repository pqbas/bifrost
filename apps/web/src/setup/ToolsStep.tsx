import { useState, type ReactElement } from "react";
import type { ToolStatusResponse, ToolsResponse } from "@bifrost/shared";
import { CopyButton, type CopyResult } from "../design/CopyButton";

function statusText({ found, version, path, required }: ToolStatusResponse): string {
  if (found) return `Found ${version ?? path ?? ""}`.trimEnd();
  return required ? "Not found" : "Not found, optional";
}

type OnCopyResult = (command: string, text: CopyResult) => void;

function InstallHelp({ tool, onCopyResult }: { tool: ToolStatusResponse; onCopyResult: OnCopyResult }): ReactElement {
  const steps = tool.install.filter(({ kind }) => kind === "install");
  return (
    <div className="tools-install">
      {steps.map(({ note, command }) => (
        <div key={`setup-command:${command}`}>
          {note !== null && <span className="dialog-hint">{note}</span>}
          <div className="setup-command">
            <code data-testid="setup-tool-command">{command}</code>
            <CopyButton text={command} label={`Copy ${command}`} testId="setup-tool-copy" onResult={(text) => onCopyResult(command, text)} />
          </div>
        </div>
      ))}
      <a href={tool.installUrl} target="_blank" rel="noreferrer" data-testid="setup-tool-link">
        Official install page
      </a>
    </div>
  );
}

export function ToolsStep({ result, running, onCheck }: { result: ToolsResponse | null; running: boolean; onCheck: () => void }): ReactElement {
  const [lastCopy, setLastCopy] = useState<{ command: string; text: CopyResult }>({ command: "", text: "" });
  const announce: OnCopyResult = (command, text) =>
    setLastCopy((last) => {
      const olderButtonWentIdle = text === "" && last.command !== command;
      return olderButtonWentIdle ? last : { command, text };
    });
  return (
    <>
      <span className="visually-hidden" role="status" data-testid="setup-copy-status">
        {lastCopy.text}
      </span>
      {!result && <p className="dialog-hint">Checking…</p>}
      <ul className="tools-list">
        {result?.tools.map((tool) => (
          <li key={`setup-tool:${tool.id}`} className="tools-row" data-testid={`setup-tool-${tool.id}`}>
            <div className="tools-head">
              <span className={tool.found ? "dot ok" : tool.required ? "dot danger" : "dot hollow"} aria-hidden="true" />
              <strong>{tool.label}</strong>{" "}
              <span className="tools-meta" data-testid="setup-tool-status">
                {statusText(tool)}
              </span>
            </div>
            <p className="dialog-hint">{tool.purpose}</p>
            {!tool.found && <InstallHelp tool={tool} onCopyResult={announce} />}
          </li>
        ))}
      </ul>
      {result?.tools.some(({ found }) => !found) && (
        <p className="dialog-hint" data-testid="setup-install-note">
          Run this in Terminal, then come back. Bifrost never installs anything for you. These commands use Homebrew. If you don't have it, use the official install page.
        </p>
      )}
      <button type="button" className="btn setup-check" onClick={onCheck} disabled={running} data-testid="setup-check">
        {running ? "Checking…" : "Check again"}
      </button>
    </>
  );
}
