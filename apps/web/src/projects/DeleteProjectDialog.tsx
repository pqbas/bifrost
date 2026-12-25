import { useState, type FormEvent, type ReactElement } from "react";
import type { ProjectSummaryResponse } from "@bifrost/shared";
import { deployPanelPath, navigate } from "../router";
import { ApiError, deleteProject } from "./api";
import { isDeployed, resourcesText, whereText } from "./cloud";
import { Dialog } from "./Dialog";

interface Props {
  project: ProjectSummaryResponse;
  root: string;
  onClose: () => void;
  onDeleted: () => void;
  onRefused: () => void;
}

const OFFLINE = "No se pudo eliminar. Revisa que el servidor local esté corriendo.";

export function DeleteProjectDialog({ project, root, onClose, onDeleted, onRefused }: Props): ReactElement {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const { cloud } = project;
  const deployed = isDeployed(cloud);
  const confirmed = !deployed || typed.trim() === project.name;
  const blocked = cloud.busy;
  const where = whereText(cloud);
  const openDeploy = (): void => navigate(deployPanelPath(project.id));

  const confirm = (e?: FormEvent): void => {
    e?.preventDefault();
    if (!confirmed || blocked || busy) return;
    setBusy(true);
    setError(null);
    deleteProject(project.id, deployed ? typed.trim() : undefined).then(onDeleted, (err: unknown) => {
      setBusy(false);
      if (err instanceof ApiError && err.status === 409) {
        setError(err.message);
        onRefused();
        return;
      }
      setError(OFFLINE);
    });
  };

  const trash = (
    <p className="dialog-hint">
      Su carpeta se mueve a <code>{root}/.trash</code>, así que puedes recuperarla desde ahí.
    </p>
  );

  return (
    <Dialog title={`¿Eliminar «${project.name}»?`} busy={busy} onClose={onClose}>
      {blocked && (
        <div className="cloud-warning" role="alert" data-testid="delete-busy">
          <p className="cloud-warning-title">Hay una operación de despliegue en curso</p>
          <p className="cloud-warning-text">Espera a que termine o cancélala desde el panel Deploy antes de eliminar el proyecto.</p>
        </div>
      )}
      {!blocked && deployed && (
        <div className="cloud-warning" role="alert" data-testid="delete-deployed-warning">
          <p className="cloud-warning-title">
            Tiene {resourcesText(cloud.resources)} {cloud.resources === 1 ? "desplegado" : "desplegados"} en AWS
          </p>
          {where && <p className="cloud-warning-where">{where}</p>}
          <p className="cloud-warning-text">
            Eliminar el proyecto no los borra. Seguirán corriendo y generando costos, y Bifrost ya no podrá destruirlos. Destrúyelos primero desde el panel Deploy.
          </p>
        </div>
      )}
      {!blocked && !deployed && (
        <p className="dialog-text">
          Su carpeta se mueve a <code>{root}/.trash</code>, así que puedes recuperarla desde ahí.
        </p>
      )}
      {(blocked || deployed) && (
        <div className="dialog-actions cloud-actions">
          <button type="button" className="btn primary" onClick={openDeploy} disabled={busy} data-testid="delete-open-deploy">
            Abrir panel Deploy
          </button>
        </div>
      )}
      {!blocked && deployed && (
        <form className="dialog-form cloud-force" onSubmit={confirm}>
          <label className="field">
            <span>
              Para eliminarlo de todos modos, escribe <strong>{project.name}</strong>
            </span>
            <input
              value={typed}
              autoComplete="off"
              spellCheck={false}
              disabled={busy}
              onChange={(e) => setTyped(e.target.value)}
              aria-label={`Escribe ${project.name} para confirmar`}
              data-testid="delete-confirm-name"
            />
          </label>
          {trash}
        </form>
      )}
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      <div className="dialog-actions">
        <button type="button" className="btn" onClick={onClose} disabled={busy}>
          Cancelar
        </button>
        <button type="button" className="btn danger" onClick={() => confirm()} disabled={busy || blocked || !confirmed} data-testid="delete-project-confirm">
          {busy ? "Eliminando…" : deployed && !blocked ? "Eliminar de todos modos" : "Eliminar"}
        </button>
      </div>
    </Dialog>
  );
}
