import { useState, type FormEvent, type ReactElement } from "react";
import { GITHUB_REPO_PATTERN, type RepoVisibility } from "@bifrost/shared";
import { Dialog } from "../projects/Dialog";
import type { GitHubSnapshot, GitHubStore } from "./store";

interface Props {
  store: GitHubStore;
  state: GitHubSnapshot;
  onClose: () => void;
  onPublished: () => void;
}

export function PublishDialog({ store, state, onClose, onPublished }: Props): ReactElement {
  const login = state.status?.account.login ?? "";
  const [owner, setOwner] = useState(login);
  const [name, setName] = useState(state.status?.suggestedName ?? "");
  const [visibility, setVisibility] = useState<RepoVisibility>("private");
  const busy = state.action === "publish";
  const owners = state.owners ?? [{ login, kind: "user" as const }];
  const nameOk = GITHUB_REPO_PATTERN.test(name.trim());

  const submit = (e: FormEvent): void => {
    e.preventDefault();
    if (!nameOk || !owner || busy) return;
    void store.publish({ owner, name: name.trim(), visibility }).then((ok) => ok && onPublished());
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
            <input value={name} onChange={(e) => setName(e.target.value)} disabled={busy} spellCheck={false} autoCapitalize="off" autoCorrect="off" data-testid="github-name" />
          </label>
        </div>
        {!nameOk && name && <p className="field-error">Usa solo letras, números, puntos, guiones y guiones bajos.</p>}
        {state.ownersError && <p className="dialog-hint">No se pudieron leer tus organizaciones. Puedes publicar en tu cuenta.</p>}
        <fieldset className="gh-visibility" disabled={busy}>
          <legend className="field-label">Visibilidad</legend>
          <label>
            <input type="radio" name="visibility" checked={visibility === "private"} onChange={() => setVisibility("private")} data-testid="github-private" />
            <span>Privado</span>
          </label>
          <label>
            <input type="radio" name="visibility" checked={visibility === "public"} onChange={() => setVisibility("public")} data-testid="github-public" />
            <span>Público</span>
          </label>
        </fieldset>
        {state.notice?.tone === "bad" && (
          <p className="field-error" role="alert" data-testid="github-publish-error">
            {state.notice.title}. {state.notice.text}
          </p>
        )}
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            Cancelar
          </button>
          <button type="submit" className="btn primary" disabled={!nameOk || !owner || busy} data-testid="github-publish-submit">
            {busy ? "Publicando…" : "Publicar"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
