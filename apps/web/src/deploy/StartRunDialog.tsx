import { useState, type ReactElement } from "react";
import { AWS_REGIONS, DESTROY_CONFIRMATION, maskAccount, type DeployKind, type DeployStatusResponse } from "@bifrost/shared";
import { Dialog } from "../projects/Dialog";
import type { DeploySnapshot, DeployStore } from "./store";

interface Props {
  kind: DeployKind;
  store: DeployStore;
  state: DeploySnapshot;
  status: DeployStatusResponse;
  saving: boolean;
  onStarted: () => void;
  onClose: () => void;
}

const DESTROY_WORD = DESTROY_CONFIRMATION;

export function StartRunDialog({ kind, store, state, status, saving, onStarted, onClose }: Props): ReactElement {
  const destroy = kind === "destroy";
  const [typed, setTyped] = useState("");
  const { settings, deployment } = status;
  const identity = state.identity;
  const locked = (deployment?.resources.length ?? 0) > 0;
  const profiles = state.profiles.includes(settings.profile) ? state.profiles : [settings.profile, ...state.profiles];
  const regions: readonly string[] = AWS_REGIONS.includes(settings.region as (typeof AWS_REGIONS)[number]) ? AWS_REGIONS : [settings.region, ...AWS_REGIONS];
  const account = identity.state === "ready" ? identity.identity.account : null;
  const wrongAccount = account !== null && locked && deployment !== null && deployment.account !== account;
  const ready = account !== null && !wrongAccount && !status.busy && !state.pending && !saving && (!destroy || typed.trim().toLowerCase() === DESTROY_WORD);
  const resources = deployment?.resources.length ?? 0;

  return (
    <Dialog title={destroy ? "Destroy infrastructure?" : "Deploy to AWS"} onClose={onClose}>
      <dl className="dp-confirm-table" data-testid="deploy-confirm">
        <dt>Account</dt>
        <dd data-testid="deploy-confirm-account">
          {identity.state === "ready" ? (
            <code>{maskAccount(identity.identity.account)}</code>
          ) : identity.state === "loading" ? (
            <span className="dp-muted">verifying…</span>
          ) : identity.state === "error" ? (
            <span className="dp-err-text">{identity.message}</span>
          ) : (
            <button className="link-btn" onClick={() => store.checkIdentity()}>
              Verify
            </button>
          )}
        </dd>
        <dt>Profile</dt>
        <dd>
          <select
            className="dp-select"
            value={settings.profile}
            disabled={status.busy || state.pending}
            onChange={(e) => store.updateSettings({ ...settings, profile: e.target.value })}
            data-testid="deploy-profile"
          >
            {profiles.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </dd>
        <dt>Region</dt>
        <dd>
          <select
            className="dp-select"
            value={settings.region}
            disabled={status.busy || state.pending || locked}
            title={locked ? "Resources are deployed in this region. Destroy them to change it." : undefined}
            onChange={(e) => store.updateSettings({ ...settings, region: e.target.value })}
            data-testid="deploy-region"
          >
            {regions.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </dd>
        {destroy && (
          <>
            <dt>Resources</dt>
            <dd>
              {resources} {resources === 1 ? "resource will be deleted" : "resources will be deleted"}
            </dd>
          </>
        )}
      </dl>
      {wrongAccount && deployment && (
        <p className="dp-confirm-warn">
          This project's resources are in account {maskAccount(deployment.account)}. Choose a profile for that account.
        </p>
      )}
      <label className="dp-check">
        <input
          type="checkbox"
          checked={settings.reviewPlan}
          disabled={status.busy || state.pending}
          onChange={(e) => store.updateSettings({ ...settings, reviewPlan: e.target.checked })}
          data-testid="deploy-review-setting"
        />
        Review the plan before applying
      </label>
      {destroy && <p className="dialog-hint">The resources and their data will be deleted.</p>}
      {destroy && (
        <label className="field dp-confirm-type">
          <span>
            Type <strong>{DESTROY_WORD}</strong> to confirm
          </span>
          <input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" spellCheck={false} autoCapitalize="off" autoCorrect="off" data-testid="deploy-confirm-input" />
        </label>
      )}
      {state.error && <p className="dp-confirm-warn">{state.error}</p>}
      <div className="dialog-actions">
        <button type="button" className="btn" onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className={`btn ${destroy ? "danger" : "primary"}`}
          disabled={!ready}
          title={saving ? "Wait for the diagram to save" : undefined}
          onClick={() => account && store.start(kind, account, onStarted, destroy ? typed.trim().toLowerCase() : undefined)}
          data-testid="deploy-confirm-start"
        >
          {destroy ? "Destroy" : "Deploy"}
        </button>
      </div>
    </Dialog>
  );
}
