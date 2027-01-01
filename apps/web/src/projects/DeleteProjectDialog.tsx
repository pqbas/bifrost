import { useState, type FormEvent, type ReactElement } from "react";
import type { ProjectSummaryResponse } from "@bifrost/shared";
import { Callout } from "../design/Callout";
import { keptChangesOf } from "../diagram/kept-change";
import { deployPanelPath, navigate } from "../router";
import { ApiError, deleteProject } from "./api";
import { cloudsText, isDeployed, resourcesText, whereText } from "./cloud";
import { Dialog } from "./Dialog";

interface Props {
  project: ProjectSummaryResponse;
  onClose: () => void;
  onDeleted: () => void;
  onRefused: () => void;
}

const OFFLINE = "Couldn't delete. Check that the local server is running.";

export function DeleteProjectDialog({ project, onClose, onDeleted, onRefused }: Props): ReactElement {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const { cloud } = project;
  const deployed = isDeployed(cloud);
  const confirmed = !deployed || typed.trim() === project.name;
  const blocked = cloud.busy;
  const where = whereText(cloud);
  const openDeploy = (): void => navigate(deployPanelPath(project.id));

  const forgetProject = (): void => {
    keptChangesOf(project.id).remove();
    onDeleted();
  };

  const confirm = (e?: FormEvent): void => {
    e?.preventDefault();
    if (!confirmed || blocked || busy) return;
    setBusy(true);
    setError(null);
    deleteProject(project.id, deployed ? typed.trim() : undefined).then(forgetProject, (err: unknown) => {
      setBusy(false);
      if (err instanceof ApiError && err.status === 409) {
        setError(err.message);
        onRefused();
        return;
      }
      setError(OFFLINE);
    });
  };

  const trash = <p className="dialog-hint">It moves to the Bifrost trash.</p>;

  return (
    <Dialog title={`Delete “${project.name}”?`} busy={busy} onClose={onClose}>
      {blocked && (
        <Callout tone="error" stack role="alert" data-testid="delete-busy">
          <p className="callout-title cloud-warning-title">A deploy is in progress</p>
          <p className="cloud-warning-text">Wait for it to finish or cancel it from the Deploy panel before deleting the project.</p>
        </Callout>
      )}
      {!blocked && deployed && (
        <Callout tone="error" stack role="alert" data-testid="delete-deployed-warning">
          <p className="callout-title cloud-warning-title">
            {resourcesText(cloud.resources)} deployed in {cloudsText(cloud)}
          </p>
          {where && <p className="cloud-warning-where">{where}</p>}
          <p className="cloud-warning-text">
            Destroy them first or they'll keep costing money.
          </p>
        </Callout>
      )}
      {!blocked && !deployed && (
        <p className="dialog-text">It moves to the Bifrost trash.</p>
      )}
      {(blocked || deployed) && (
        <div className="dialog-actions cloud-actions">
          <button type="button" className="btn primary" onClick={openDeploy} disabled={busy} data-testid="delete-open-deploy">
            Open Deploy panel
          </button>
        </div>
      )}
      {!blocked && deployed && (
        <form className="dialog-form cloud-force" onSubmit={confirm}>
          <label className="field">
            <span>
              To delete it anyway, type <strong>{project.name}</strong>
            </span>
            <input
              value={typed}
              autoComplete="off"
              spellCheck={false} autoCapitalize="off" autoCorrect="off"
              disabled={busy}
              onChange={(e) => setTyped(e.target.value)}
              aria-label={`Type ${project.name} to confirm`}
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
          Cancel
        </button>
        <button type="button" className="btn danger" onClick={() => confirm()} disabled={busy || blocked || !confirmed} data-testid="delete-project-confirm">
          {busy ? "Deleting…" : deployed && !blocked ? "Delete anyway" : "Delete"}
        </button>
      </div>
    </Dialog>
  );
}
