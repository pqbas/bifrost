import { useState, type FormEvent, type ReactElement } from "react";
import {
  COLLABORATOR_PERMISSIONS,
  DEFAULT_COLLABORATOR_PERMISSION,
  GITHUB_LOGIN_PATTERN,
  type CollaboratorPermission,
  type GitHubAccount,
  type GitHubRepoLink,
  type GitHubSync,
} from "@bifrost/shared";
import { count, PERMISSION_LABEL } from "./format";
import { PublishDialog } from "./PublishDialog";
import type { GitHubSnapshot, GitHubStore } from "./store";
import "./github.css";
import { PanelHeader } from "../shell/Shell";
import { GitHubMark } from "../design/brand";

interface Props {
  store: GitHubStore;
  state: GitHubSnapshot;
  onClose: () => void;
}

function AccountHelp({ account, onRetry, busy }: { account: GitHubAccount; onRetry: () => void; busy: boolean }): ReactElement {
  const missing = account.state === "missing";
  return (
    <section className="gh-box warn" data-testid="github-account-help">
      <strong>{missing ? "Falta la CLI de GitHub" : account.state === "logged-out" ? "Inicia sesión en GitHub" : "GitHub no responde"}</strong>
      {account.state === "error" && account.detail && <p>{account.detail}</p>}
      <code>{missing ? "brew install gh" : account.state === "error" ? "gh auth status" : "gh auth login"}</code>
      <button className="btn small" onClick={onRetry} disabled={busy} data-testid="github-recheck">
        {busy ? "Revisando…" : "Volver a revisar"}
      </button>
    </section>
  );
}

function syncLines(sync: GitHubSync): string[] {
  const lines: string[] = [];
  if (sync.behind > 0) lines.push(`${count(sync.behind, "cambio", "cambios")} del equipo por traer`);
  if (sync.bifrostChanges.length > 0) lines.push(`${count(sync.bifrostChanges.length, "archivo", "archivos")} de Bifrost por subir`);
  else if (sync.ahead > 0) lines.push(`${count(sync.ahead, "commit", "commits")} por subir`);
  return lines.length ? lines : ["Al día con GitHub"];
}

function SyncSection({ repo, sync, state, store }: { repo: GitHubRepoLink; sync: GitHubSync; state: GitHubSnapshot; store: GitHubStore }): ReactElement {
  const lines = syncLines(sync);
  const tone = sync.behind > 0 || sync.ahead > 0 || sync.bifrostChanges.length > 0 ? "wait" : "ok";
  const busy = state.action !== null;
  const canPush = sync.behind === 0 && (sync.bifrostChanges.length > 0 || sync.ahead > 0);
  return (
    <section className="gh-section" data-testid="github-sync">
      <div className="gh-section-title">Repositorio</div>
      <div className="gh-box solid">
        <div className="gh-repo">
          <a href={repo.url} target="_blank" rel="noreferrer" data-testid="github-repo-link">
            {repo.owner}/{repo.name}
          </a>
          <span className="badge outline">{repo.visibility === "private" ? "Privado" : "Público"}</span>
          <span className="badge mono">{repo.branch}</span>
        </div>
        <div className={`gh-state ${tone}`} data-testid="github-sync-state">
          {lines.map((line) => (
            <div key={line} className="gh-state-line">
              <span className="gh-dot" aria-hidden="true" />
              {line}
            </div>
          ))}
        </div>
        {sync.fetchError && <div className="dp-err-text">No se pudo revisar GitHub: {sync.fetchError}</div>}
        <div className="gh-actions">
          <button className={`btn small${sync.behind > 0 ? " primary" : ""}`} onClick={() => void store.pull()} disabled={busy} data-testid="github-pull">
            {state.action === "pull" ? "Trayendo…" : "Traer cambios"}
          </button>
          <button className={`btn small${canPush ? " primary" : ""}`} onClick={() => void store.push()} disabled={busy || sync.behind > 0} title={sync.behind > 0 ? "Primero trae los cambios del equipo" : undefined} data-testid="github-push">
            {state.action === "push" ? "Subiendo…" : "Subir cambios"}
          </button>
        </div>
        {sync.bifrostChanges.length > 0 && (
          <details className="gh-files">
            <summary>Archivos de Bifrost por subir</summary>
            <ul>
              {sync.bifrostChanges.map((f) => (
                <li key={f}>
                  <code>{f}</code>
                </li>
              ))}
            </ul>
          </details>
        )}
        {sync.otherChanges.length > 0 && (
          <div className="gh-note" data-testid="github-other-changes">
            {count(sync.otherChanges.length, "archivo de código no se sube", "archivos de código no se suben")} desde aquí.
          </div>
        )}
      </div>
    </section>
  );
}

function Collaborators({ state, store, self }: { state: GitHubSnapshot; store: GitHubStore; self: string | null }): ReactElement {
  const [username, setUsername] = useState("");
  const [permission, setPermission] = useState<CollaboratorPermission>(DEFAULT_COLLABORATOR_PERMISSION);
  const busy = state.action !== null;
  const clean = username.trim().replace(/^@/, "");
  const valid = GITHUB_LOGIN_PATTERN.test(clean);
  const list = state.collaborators;

  const submit = (e: FormEvent): void => {
    e.preventDefault();
    if (!valid || busy) return;
    void store.invite(clean, permission).then((ok) => ok && setUsername(""));
  };

  return (
    <section className="gh-section" data-testid="github-collaborators">
      <div className="gh-section-title">Equipo</div>
      <form className="gh-invite" onSubmit={submit}>
        <input className="input" placeholder="usuario de GitHub" value={username} onChange={(e) => setUsername(e.target.value)} disabled={busy} spellCheck={false} aria-label="Usuario de GitHub" data-testid="github-invite-user" />
        <select className="select" value={permission} onChange={(e) => setPermission(e.target.value as CollaboratorPermission)} disabled={busy} aria-label="Permiso" data-testid="github-invite-permission">
          {COLLABORATOR_PERMISSIONS.map((p) => (
            <option key={p} value={p}>
              {PERMISSION_LABEL[p]}
            </option>
          ))}
        </select>
        <button className="btn small primary" type="submit" disabled={!valid || busy} data-testid="github-invite">
          {state.action === "invite" ? "Invitando…" : "Invitar"}
        </button>
      </form>
      {state.collaboratorsError && <div className="dp-err-text">{state.collaboratorsError}</div>}
      {!list && !state.collaboratorsError && <div className="dp-muted">Cargando equipo…</div>}
      {list && (
        <ul className="gh-people">
          {list.collaborators.map((c) => (
            <li key={c.login} data-testid="github-collaborator">
              <span className="gh-login">@{c.login}</span>
              <span className="gh-perm">{PERMISSION_LABEL[c.permission]}</span>
              {c.login.toLowerCase() === self?.toLowerCase() ? (
                <span className="dp-muted gh-you">tú</span>
              ) : (
                <button className="link-btn gh-remove" onClick={() => void store.remove(c.login)} disabled={busy}>
                  Quitar
                </button>
              )}
            </li>
          ))}
          {list.invitations.map((i) => (
            <li key={i.id} className="pending" data-testid="github-invitation">
              <span className="gh-login">@{i.login}</span>
              <span className="gh-perm">{PERMISSION_LABEL[i.permission]}</span>
              <span className="badge warn">Invitación pendiente</span>
              <button className="link-btn gh-remove" onClick={() => void store.cancel(i.id)} disabled={busy}>
                Cancelar
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function GitHubPanel({ store, state, onClose }: Props): ReactElement {
  const [publishing, setPublishing] = useState(false);
  const status = state.status;
  const account = status?.account ?? null;
  const ready = account?.state === "ready";

  const openPublish = (): void => {
    store.loadOwners();
    setPublishing(true);
  };

  return (
    <aside className="gh-panel" aria-label="GitHub" data-testid="github-panel">
      <PanelHeader
        title={
          <>
            <GitHubMark size={14} />
            GitHub
          </>
        }
        meta={!status ? "conectando…" : ready ? `@${account?.login}` : "sin sesión de GitHub"}
        onClose={onClose}
        closeLabel="Cerrar panel de GitHub"
      />
      <div className="gh-scroll">
        {state.notice && (
          <div className={`gh-notice ${state.notice.tone}`} role={state.notice.tone === "bad" ? "alert" : "status"} data-testid="github-notice">
            <div className="gh-notice-head">
              <strong>{state.notice.title}</strong>
              <button className="link-btn" onClick={store.dismiss} aria-label="Cerrar aviso">
                ×
              </button>
            </div>
            <div>{state.notice.text}</div>
          </div>
        )}
        {state.loadError && <div className="dp-err-text">No se pudo leer el estado de GitHub: {state.loadError}</div>}
        {account && !ready && !status?.repo && <AccountHelp account={account} onRetry={store.refresh} busy={state.refreshing} />}
        {status && !status.repo && (
          <section className="gh-empty" data-testid="github-unpublished">
            <button className="btn primary" onClick={openPublish} disabled={!ready || state.action !== null} data-testid="github-publish">
              Publicar en GitHub
            </button>
          </section>
        )}
        {status?.repo && status.sync && <SyncSection repo={status.repo} sync={status.sync} state={state} store={store} />}
        {status?.repo && account && !ready && <AccountHelp account={account} onRetry={store.refresh} busy={state.refreshing} />}
        {status?.repo && ready && <Collaborators state={state} store={store} self={account?.login ?? null} />}
      </div>
      {publishing && <PublishDialog store={store} state={state} onClose={() => setPublishing(false)} />}
    </aside>
  );
}
