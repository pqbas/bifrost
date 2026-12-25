import { useState, type KeyboardEvent, type ReactElement } from "react";
import { Boxes, Check, ExternalLink, Pencil, Trash, Waypoints, X } from "lucide-react";
import { PROJECT_NAME_MAX, type ProjectSummaryResponse } from "@bifrost/shared";
import { ago } from "../github/format";
import { followLink, navigate, projectPath } from "../router";
import { GitHubMark } from "../design/brand";
import { nameErrorText, renameProject } from "./api";
import { cloudTitle, isDeployed } from "./cloud";

interface Props {
  project: ProjectSummaryResponse;
  root: string;
  onRenamed: () => void;
  onDelete: (project: ProjectSummaryResponse) => void;
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

type Tone = "ok" | "run" | "danger" | "warn" | "idle";

const RUN_TONE: Record<string, Tone> = { running: "run", review: "warn", succeeded: "ok", failed: "danger", cancelled: "idle", discarded: "idle" };
const RUN_TEXT: Record<string, string> = { running: "en curso", review: "esperando revisión", succeeded: "exitosa", failed: "falló", cancelled: "cancelada", discarded: "descartada" };

export function stackState(project: ProjectSummaryResponse): { tone: Tone; text: string } {
  if (project.cloud.busy) return { tone: "run", text: "Desplegando" };
  if (isDeployed(project.cloud)) return { tone: "ok", text: "Desplegado" };
  if (project.lastRun?.status === "failed") return { tone: "danger", text: "Falló" };
  return { tone: "idle", text: "Borrador" };
}

export function ProjectRow({ project, root, onRenamed, onDelete }: Props): ReactElement {
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const href = projectPath(project.id);
  const state = stackState(project);
  const run = project.lastRun;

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
        <span className="project-folder" title={project.folder}>
          {project.folder.startsWith(`${root}/`) ? `./${project.folder.slice(root.length + 1)}` : project.folder}
        </span>
      </div>
      <div className="stack-cell">
        <span className={`badge ${state.tone}`} title={cloudTitle(project.cloud)} data-testid={project.cloud.busy || isDeployed(project.cloud) ? "project-deployed" : undefined}>
          {state.tone === "run" ? <span className="spinner" aria-hidden="true" /> : <span className={`dot ${state.tone === "idle" ? "hollow" : state.tone}`} aria-hidden="true" />}
          {state.text}
        </span>
      </div>
      <div className="stack-cell num">{project.cloud.resources > 0 ? project.cloud.resources : <span className="faint">—</span>}</div>
      <div className="stack-cell mono">{project.cloud.region ?? <span className="faint">—</span>}</div>
      <div className="stack-cell">
        {run ? (
          <span className="stack-run" title={new Date(run.at).toLocaleString("es")}>
            <span className={`dot ${RUN_TONE[run.status] ?? "idle"}`} aria-hidden="true" />
            <span>
              {run.kind === "destroy" ? "Destrucción" : "Despliegue"} {RUN_TEXT[run.status] ?? run.status}
              <small>{ago(run.at)}</small>
            </span>
          </span>
        ) : (
          <span className="faint">Sin ejecuciones</span>
        )}
      </div>
      <div className="stack-cell">
        {project.repo ? (
          <a className="stack-repo" href={project.repo.url} target="_blank" rel="noreferrer" title={project.repo.url}>
            <GitHubMark size={12} />
            <span>
              {project.repo.owner}/{project.repo.name}
            </span>
            <ExternalLink size={11} />
          </a>
        ) : (
          <span className="faint">—</span>
        )}
      </div>
      <div className="stack-cell stack-shape" title={`${plural(project.blocks, "bloque", "bloques")} · ${plural(project.connections, "conexión", "conexiones")}`}>
        <span>
          <Boxes size={12} />
          {project.blocks}
        </span>
        <span>
          <Waypoints size={12} />
          {project.connections}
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
