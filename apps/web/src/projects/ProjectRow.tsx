import { useState, type KeyboardEvent, type ReactElement } from "react";
import { Check, Pencil, Trash, X } from "lucide-react";
import { PROJECT_NAME_MAX, type ProjectSummaryResponse } from "@bifrost/shared";
import { ago } from "../github/format";
import { followLink, navigate, projectPath } from "../router";
import { nameErrorText, renameProject } from "./api";
import { cloudTitle, isDeployed } from "./cloud";

interface Props {
  project: ProjectSummaryResponse;
  onRenamed: () => void;
  onDelete: (project: ProjectSummaryResponse) => void;
}

type Tone = "ok" | "run" | "danger" | "warn" | "idle";

export function stackState(project: ProjectSummaryResponse): { tone: Tone; text: string } {
  if (project.cloud.busy) return { tone: "run", text: "Desplegando" };
  if (isDeployed(project.cloud)) return { tone: "ok", text: "Desplegado" };
  if (project.lastRun?.status === "failed") return { tone: "danger", text: "Falló" };
  return { tone: "idle", text: "Borrador" };
}

export function ProjectRow({ project, onRenamed, onDelete }: Props): ReactElement {
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const href = projectPath(project.id);
  const state = stackState(project);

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
        if (draft === null && !(e.target as HTMLElement).closest("a, button, input")) navigate(href);
      }}
    >
      <div className="stack-cell stack-name">
        {draft === null ? (
          <a className="project-open" href={href} onClick={followLink(href)} aria-label={`Abrir ${project.name}`}>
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
              aria-label="Nuevo nombre del proyecto"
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
      <div className="stack-cell">
        <span className={`badge ${state.tone}`} title={cloudTitle(project.cloud)} data-testid={project.cloud.busy || isDeployed(project.cloud) ? "project-deployed" : undefined}>
          {state.tone === "run" ? <span className="spinner" aria-hidden="true" /> : <span className={`dot ${state.tone === "idle" ? "hollow" : state.tone}`} aria-hidden="true" />}
          {state.text}
        </span>
      </div>
      <div className="stack-cell muted">{ago(project.editedAt)}</div>
      <div className="stack-cell stack-actions">
        {draft === null ? (
          <>
            <button type="button" className="icon-btn" onClick={() => setDraft(project.name)} aria-label="Renombrar" title="Renombrar" data-testid="rename-project">
              <Pencil size={13} />
            </button>
            <button type="button" className="icon-btn danger" onClick={() => onDelete(project)} aria-label="Eliminar" title="Eliminar" data-testid="delete-project">
              <Trash size={13} />
            </button>
          </>
        ) : (
          <>
            <button type="button" className="icon-btn" onClick={save} disabled={busy} aria-label="Guardar" title="Guardar" data-testid="rename-save">
              <Check size={14} />
            </button>
            <button type="button" className="icon-btn" onClick={stopEditing} disabled={busy} aria-label="Cancelar" title="Cancelar">
              <X size={14} />
            </button>
          </>
        )}
      </div>
    </li>
  );
}
