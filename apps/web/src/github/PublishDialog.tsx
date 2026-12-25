import { useState, type FormEvent, type ReactElement } from "react";
import { GITHUB_REPO_PATTERN, type RepoVisibility } from "@bifrost/shared";
import { Dialog } from "../projects/Dialog";
import type { GitHubSnapshot, GitHubStore } from "./store";

interface Props {
  store: GitHubStore;
  state: GitHubSnapshot;
  onClose: () => void;
}

export function PublishDialog({ store, state, onClose }: Props): ReactElement {
  const login = state.status?.account.login ?? "";
  const [owner, setOwner] = useState(login);
  const [name, setName] = useState(state.status?.suggestedName ?? "");
  const [visibility, setVisibility] = useState<RepoVisibility>("private");
  const [description, setDescription] = useState("");
  const busy = state.action === "publish";
  const owners = state.owners ?? [{ login, kind: "user" as const }];
  const nameOk = GITHUB_REPO_PATTERN.test(name.trim());

  const submit = (e: FormEvent): void => {
    e.preventDefault();
    if (!nameOk || !owner || busy) return;
    const trimmed = description.trim();
    void store.publish({ owner, name: name.trim(), visibility, ...(trimmed ? { description: trimmed } : {}) }).then((ok) => ok && onClose());
  };

  return (
    <Dialog title="Publicar en GitHub" busy={busy} onClose={onClose}>
      <form className="dialog-form gh-form" onSubmit={submit} data-testid="github-publish-dialog">
        <div className="gh-row">
          <label className="field gh-owner">
            Dueño
            <select value={owner} onChange={(e) => setOwner(e.target.value)} disabled={busy} data-testid="github-owner">
              {owners.map((o) => (
                <option key={o.login} value={o.login}>
                  {o.login}
                  {o.kind === "org" ? " (organización)" : ""}
                </option>
              ))}
            </select>
          </label>
          <span className="gh-slash" aria-hidden="true">
            /
          </span>
          <label className="field gh-name">
            Repositorio
            <input value={name} onChange={(e) => setName(e.target.value)} disabled={busy} spellCheck={false} data-testid="github-name" />
          </label>
        </div>
        {!nameOk && name && <p className="field-error">Usa solo letras, números, puntos, guiones y guiones bajos.</p>}
        {state.ownersError && <p className="dialog-hint">No se pudieron leer tus organizaciones ({state.ownersError}). Puedes publicar en tu cuenta.</p>}
        <fieldset className="gh-visibility" disabled={busy}>
          <legend className="field-label">Visibilidad</legend>
          <label>
            <input type="radio" name="visibility" checked={visibility === "private"} onChange={() => setVisibility("private")} data-testid="github-private" />
            <span>
              <strong>Privado</strong> solo tú y quienes invites
            </span>
          </label>
          <label>
            <input type="radio" name="visibility" checked={visibility === "public"} onChange={() => setVisibility("public")} data-testid="github-public" />
            <span>
              <strong>Público</strong> cualquiera puede verlo
            </span>
          </label>
        </fieldset>
        <label className="field">
          Descripción (opcional)
          <input value={description} onChange={(e) => setDescription(e.target.value)} disabled={busy} maxLength={350} data-testid="github-description" />
        </label>
        <div className="gh-contents">
          <div>
            <strong>Se sube:</strong> <code>code/</code>, los <code>HANDOFF.md</code>, <code>terraform/</code>, un <code>README.md</code> y un <code>.gitignore</code>.
          </div>
          <div className="dp-muted">
            <strong>Nunca se sube:</strong> <code>deploy/</code> con el estado de Terraform y las ejecuciones, ni secretos como <code>.env</code>.
          </div>
        </div>
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            Cancelar
          </button>
          <button type="submit" className="btn primary" disabled={!nameOk || !owner || busy} data-testid="github-publish-submit">
            {busy ? "Publicando…" : "Crear repositorio y publicar"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
