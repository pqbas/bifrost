import { useState, type KeyboardEvent, type ReactElement } from "react";
import { Check, Pencil, Trash, X } from "lucide-react";
import { lastRunNote, PROJECT_NAME_MAX, STACK_TONE, type ProjectSummaryResponse } from "@bifrost/shared";
import { LastRun, MissingWork, StackMark, stackText } from "../deploy/ProjectState";
import { ago } from "../github/format";
import { followLink, navigate, projectPath } from "../router";
import { nameErrorText, renameProject } from "./api";
import { ProjectSyncCell } from "./ProjectSyncCell";
import { cloudTitle, isDeployed } from "./cloud";

interface Props {
  project: ProjectSummaryResponse;
  onRenamed: () => void;
  onDelete: (project: ProjectSummaryResponse) => void;
}

export function ProjectRow({ project, onRenamed, onDelete }: Props): ReactElement {
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const href = projectPath(project.id);
  const { stack } = project;

  const stopEditing = (): void => {
    setDraft(null);
    setError(null);
  };

  const save = (): void => {
    const name = draft?.trim() ?? "";
    if (!name || name === project.name) return stopEditing();
    setBusy(true);
    renameProject(project.id, name).then(
      () => {
        setBusy(false);
        stopEditing();
        onRenamed();
      },
      (err: unknown) => {
        setBusy(false);
        setError(nameErrorText(err));
      },
    );
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === "Enter") save();
    if (e.key === "Escape") stopEditing();
  };

  return (
    <li
      className="stack-row"
      data-testid="project-card"
      data-project-id={project.id}
      onClick={(e) => {
        if (draft === null && !(e.target as HTMLElement).closest("a, button, input, .missing-detail")) navigate(href);
      }}
    >
      <div className="stack-cell stack-name">
        {draft === null ? (
          <a className="project-open" href={href} onClick={followLink(href)} aria-label={`Open ${project.name}`}>
            <span className="project-name">{project.name}</span>
          </a>
        ) : (
          <div className="project-rename">
            <input
              autoFocus
              className="input"
              value={draft}
              maxLength={PROJECT_NAME_MAX}
              disabled={busy}
              aria-label="New project name"
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={onKey}
              data-testid="rename-input"
            />
            {error && (
              <p className="field-error" role="alert">
                {error}
              </p>
            )}
          </div>
        )}
      </div>
      <div className="stack-cell stack-state">
        <span
          className="badge"
          title={isDeployed(project.cloud) ? cloudTitle(project.cloud) : undefined}
          data-testid="project-stack"
          data-stack-state={stack.state}
          data-tone={STACK_TONE[stack.state]}
        >
          <StackMark stack={stack} />
          {stackText(stack)}
        </span>
        <LastRun note={lastRunNote(stack, project.lastRun)} className="stack-last-run" testId="project-last-run" />
      </div>
      <ProjectSyncCell sync={project.sync} />
      <div className="stack-cell muted">{ago(project.editedAt)}</div>
      <div className="stack-cell stack-actions">
        {draft === null ? (
          <>
            <button type="button" className="icon-btn" onClick={() => setDraft(project.name)} aria-label="Rename" title="Rename" data-testid="rename-project">
              <Pencil size={13} />
            </button>
            <button type="button" className="icon-btn danger" onClick={() => onDelete(project)} aria-label="Delete" title="Delete" data-testid="delete-project">
              <Trash size={13} />
            </button>
          </>
        ) : (
          <>
            <button type="button" className="icon-btn" onClick={save} disabled={busy} aria-label="Save" title="Save" data-testid="rename-save">
              <Check size={14} />
            </button>
            <button type="button" className="icon-btn" onClick={stopEditing} disabled={busy} aria-label="Cancel" title="Cancel">
              <X size={14} />
            </button>
          </>
        )}
      </div>
      <MissingWork stack={stack} className="stack-missing" buttonClass="link-btn" testId="project-missing" />
    </li>
  );
}
