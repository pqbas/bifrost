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
import { ago, count, PERMISSION_LABEL } from "./format";
import { PublishDialog } from "./PublishDialog";
import type { GitHubSnapshot, GitHubStore } from "./store";
import "./github.css";
import { PanelHeader } from "../shell/Shell";
import { GitHubMark } from "../design/brand";

interface Props {
  store: GitHubStore;
  state: GitHubSnapshot;
  projectFolder: string;
  onClose: () => void;
}

function AccountHelp({ account, onRetry, busy }: { account: GitHubAccount; onRetry: () => void; busy: boolean }): ReactElement {
  const missing = account.state === "missing";
  return (
    <section className="gh-box warn" data-testid="github-account-help">
      <strong>{missing ? "Falta la CLI de GitHub" : account.state === "logged-out" ? "Inicia sesión en GitHub" : "GitHub no responde"}</strong>
      <p>
        {missing
          ? "Bifrost usa tu sesión de la CLI de GitHub (gh) para crear el repositorio e invitar al equipo. Nunca guarda tokens."
          : account.state === "logged-out"
            ? "gh está instalado, pero no tiene una sesión activa en github.com."
            : account.detail ?? "gh no pudo leer tu usuario."}
      </p>
      <ol className="gh-steps">
        {missing && (
          <li>
            Instálala con <code>brew install gh</code> (o desde cli.github.com).
          </li>
        )}
        {account.state === "error" ? (
          <li>
            Revisa tu sesión con <code>gh auth status</code> en una terminal.
          </li>
        ) : (
          <li>
            Ejecuta <code>gh auth login</code> en una terminal, elige GitHub.com y HTTPS.
          </li>
        )}
        <li>Vuelve aquí y revisa otra vez.</li>
      </ol>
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

function SyncSection({ repo, sync, state, store, projectFolder }: { repo: GitHubRepoLink; sync: GitHubSync; state: GitHubSnapshot; store: GitHubStore; projectFolder: string }): ReactElement {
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
        <div className="gh-meta dp-muted">
          Último pull {ago(sync.lastPull)} · último push {ago(sync.lastPush)} · revisado {ago(sync.fetchedAt)}
        </div>
        <div className="gh-actions">
          <button className={`btn small${sync.behind > 0 ? " primary" : ""}`} onClick={() => void store.pull()} disabled={busy} data-testid="github-pull">
            {state.action === "pull" ? "Trayendo…" : "Traer cambios"}
          </button>
          <button className={`btn small${canPush ? " primary" : ""}`} onClick={() => void store.push()} disabled={busy || sync.behind > 0} title={sync.behind > 0 ? "Primero trae los cambios del equipo" : "Sube los documentos, el Terraform y el código inicial que generó Bifrost"} data-testid="github-push">
            {state.action === "push" ? "Subiendo…" : "Subir cambios"}
          </button>
          <button className="btn small" onClick={store.refresh} disabled={busy || state.refreshing} data-testid="github-refresh">
            {state.refreshing ? "Revisando…" : "Revisar"}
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
            {count(sync.otherChanges.length, "archivo de código cambió", "archivos de código cambiaron")} en esta carpeta y no se suben con Subir cambios:{" "}
            {sync.otherChanges.slice(0, 4).map((f, i) => (
              <span key={f}>
                {i > 0 && ", "}
                <code>{f}</code>
              </span>
            ))}
            {sync.otherChanges.length > 4 && "…"}. El código se edita en el repositorio.
          </div>
        )}
      </div>
      <p className="gh-hint">
        Desplegar usa el código de <code>code/</code> en {projectFolder}. {sync.behind > 0 ? "Trae los cambios del equipo antes de desplegar." : "Trae los cambios del equipo antes de cada despliegue."}
      </p>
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
      <p className="gh-hint">Cada persona recibe un correo de GitHub y entra al repositorio cuando acepta la invitación.</p>
    </section>
  );
}

export function GitHubPanel({ store, state, projectFolder, onClose }: Props): ReactElement {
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
            {status?.simulated && (
              <span className="badge mono warn dp-sim" title="El servidor usa un GitHub simulado: nada llega a github.com" data-testid="github-simulated">
                simulado
              </span>
            )}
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
            <p>
              Crea un repositorio en GitHub con el código de cada bloque, los <code>HANDOFF.md</code> y el Terraform generado, y compártelo con el equipo que va a construir el proyecto.
            </p>
            <button className="btn primary" onClick={openPublish} disabled={!ready || state.action !== null} data-testid="github-publish">
              Publicar en GitHub
            </button>
          </section>
        )}
        {status?.repo && status.sync && <SyncSection repo={status.repo} sync={status.sync} state={state} store={store} projectFolder={projectFolder} />}
        {status?.repo && account && !ready && <AccountHelp account={account} onRetry={store.refresh} busy={state.refreshing} />}
        {status?.repo && ready && <Collaborators state={state} store={store} self={account?.login ?? null} />}
      </div>
      {publishing && <PublishDialog store={store} state={state} onClose={() => setPublishing(false)} />}
    </aside>
  );
}
