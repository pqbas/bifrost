import { useState, type ReactElement } from "react";
import { AWS_REGIONS, DESTROY_CONFIRMATION, maskAccount, principalOf, type DeployKind, type DeployStatusResponse } from "@bifrost/shared";
import { Dialog } from "../projects/Dialog";
import type { DeploySnapshot, DeployStore } from "./store";

interface Props {
  kind: DeployKind;
  store: DeployStore;
  state: DeploySnapshot;
  status: DeployStatusResponse;
  projectName: string;
  saving: boolean;
  onStarted: () => void;
  onClose: () => void;
}

const DESTROY_WORD = DESTROY_CONFIRMATION;

export function StartRunDialog({ kind, store, state, status, projectName, saving, onStarted, onClose }: Props): ReactElement {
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
    <Dialog title={destroy ? "¿Destruir la infraestructura?" : "Desplegar en AWS"} onClose={onClose}>
      <dl className="dp-confirm-table" data-testid="deploy-confirm">
        <dt>Proyecto</dt>
        <dd>{projectName}</dd>
        <dt>Cuenta</dt>
        <dd data-testid="deploy-confirm-account">
          {identity.state === "ready" ? (
            <>
              <code title="Número de cuenta enmascarado">{maskAccount(identity.identity.account)}</code>
              {identity.identity.arn && <span className="dp-muted dp-principal"> · {principalOf(identity.identity.arn)}</span>}
            </>
          ) : identity.state === "loading" ? (
            <span className="dp-muted">verificando…</span>
          ) : identity.state === "error" ? (
            <span className="dp-err-text">{identity.message}</span>
          ) : (
            <button className="link-btn" onClick={() => store.checkIdentity()}>
              Verificar
            </button>
          )}
        </dd>
        <dt>Perfil</dt>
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
        <dt>Región</dt>
        <dd>
          <select
            className="dp-select"
            value={settings.region}
            disabled={status.busy || state.pending || locked}
            title={locked ? "Hay recursos desplegados en esta región. Destrúyelos para cambiarla." : undefined}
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
            <dt>Recursos</dt>
            <dd>
              {resources} {resources === 1 ? "recurso se borrará" : "recursos se borrarán"}
            </dd>
          </>
        )}
      </dl>
      {wrongAccount && deployment && (
        <p className="dp-confirm-warn">
          Los recursos de este proyecto están en la cuenta {maskAccount(deployment.account)}. Elige un perfil de esa cuenta.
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
        Revisar el plan antes de aplicar
      </label>
      <p className="dialog-hint">
        {destroy
          ? "Bifrost ejecutará init, plan -destroy y destroy. Los recursos y sus datos se borrarán."
          : `Bifrost ejecutará init, validate, plan y apply${settings.reviewPlan ? ", con una pausa para revisar el plan" : " sin pausas"}. Los recursos pueden generar costos mientras existan.`}
      </p>
      {destroy && (
        <label className="field dp-confirm-type">
          <span>
            Escribe <strong>{DESTROY_WORD}</strong> para confirmar
          </span>
          <input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" data-testid="deploy-confirm-input" />
        </label>
      )}
      {state.error && <p className="dp-confirm-warn">{state.error}</p>}
      <div className="dialog-actions">
        <button type="button" className="btn" onClick={onClose}>
          Cancelar
        </button>
        <button
          type="button"
          className={`btn ${destroy ? "danger" : "primary"}`}
          disabled={!ready}
          title={saving ? "Espera a que se guarde el diagrama" : undefined}
          onClick={() => account && store.start(kind, account, onStarted, destroy ? typed.trim().toLowerCase() : undefined)}
          data-testid="deploy-confirm-start"
        >
          {destroy ? "Destruir" : "Desplegar"}
        </button>
      </div>
    </Dialog>
  );
}
