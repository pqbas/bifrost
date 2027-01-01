import { useState, type ReactElement } from "react";
import { CLOUD_PROVIDERS, DESTROY_CONFIRMATION, type CloudProvider, type DeployKind, type DeployStartRequest, type DeployStatusResponse } from "@bifrost/shared";
import { Dialog } from "../projects/Dialog";
import { TARGET_CLOUDS } from "./clouds";
import type { DeploySnapshot, DeployStore } from "./store";
import { TARGET_SECTIONS } from "./target-sections";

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

/** What pressing the button confirms, or null while some target is not verified. */
function confirmation(targets: readonly CloudProvider[], { identities }: DeploySnapshot): Pick<DeployStartRequest, "account" | "gcp"> | null {
  let confirmed: Pick<DeployStartRequest, "account" | "gcp"> = {};
  for (const cloud of targets) {
    const part = TARGET_CLOUDS[cloud].confirm(identities);
    if (!part) return null;
    confirmed = { ...confirmed, ...part };
  }
  return confirmed;
}

export function StartRunDialog({ kind, store, state, status, saving, onStarted, onClose }: Props): ReactElement {
  const destroy = kind === "destroy";
  const [typed, setTyped] = useState("");
  const [drafts, setDrafts] = useState<Partial<Record<CloudProvider, string>>>({});
  const { settings, deployment } = status;
  const targets = status.targets[kind];
  const confirmed = confirmation(targets, state);
  const wrongTarget = targets.some((cloud) => TARGET_CLOUDS[cloud].isWrong(state, status, drafts[cloud] ?? null));
  const word = typed.trim().toLowerCase();
  const ready = confirmed !== null && !wrongTarget && !status.busy && !state.pending && !saving && (!destroy || word === DESTROY_WORD);
  const resources = deployment?.resources.length ?? 0;

  return (
    <Dialog title={destroy ? "Destroy infrastructure?" : `Deploy to ${targets.map((c) => CLOUD_PROVIDERS[c].label).join(" and ")}`} onClose={onClose}>
      {targets.map((cloud) => {
        const TargetSection = TARGET_SECTIONS[cloud];
        return (
          <TargetSection
            key={cloud}
            store={store}
            state={state}
            status={status}
            draft={drafts[cloud] ?? null}
            onDraft={(draft) => setDrafts((current) => ({ ...current, [cloud]: draft }))}
          />
        );
      })}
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
      {destroy && (
        <p className="dialog-hint">
          {resources} {resources === 1 ? "resource and its data" : "resources and their data"} will be deleted.
        </p>
      )}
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
          onClick={() => confirmed && store.start({ kind, ...confirmed, ...(destroy ? { confirm: word } : {}) }, onStarted)}
          data-testid="deploy-confirm-start"
        >
          {destroy ? "Destroy" : "Deploy"}
        </button>
      </div>
    </Dialog>
  );
}
