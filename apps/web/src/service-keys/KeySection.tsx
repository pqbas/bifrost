import { useRef, useState, type FormEvent, type ReactElement } from "react";
import { externalServiceKeyLabel, settingsOf, type BlockProperties } from "@bifrost/shared";
import { KeyRound } from "lucide-react";
import { removeServiceKey, saveServiceKey } from "./api";
import { NoticeSlot } from "../notices/Notices";
import { noticeId } from "../notices/store";
import { ConfirmDialog } from "../projects/ConfirmDialog";
import type { ServiceKeys } from "./store";
import "./service-keys.css";

interface Props {
  projectId: string;
  nodeId: string;
  properties: BlockProperties | undefined;
  keys: ServiceKeys;
}

export function KeySection({ projectId, nodeId, properties, keys }: Props): ReactElement {
  const settings = settingsOf("externalService", properties);
  const label = externalServiceKeyLabel(settings);
  const saved = keys.saved.has(nodeId);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [asking, setAsking] = useState(false);
  const removing = useRef(false);

  const save = (e: FormEvent): void => {
    e.preventDefault();
    if (!draft.trim()) return;
    setBusy(true);
    setError(null);
    saveServiceKey(projectId, nodeId, { service: settings.service, value: draft })
      .then(() => {
        setDraft("");
        setEditing(false);
        keys.mark(nodeId, true);
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
      .finally(() => setBusy(false));
  };

  const remove = (): void => {
    if (removing.current) return;
    removing.current = true;
    setBusy(true);
    setError(null);
    removeServiceKey(projectId, nodeId)
      .then(
        () => keys.mark(nodeId, false),
        () => setError("Couldn't remove the key."),
      )
      .finally(() => {
        removing.current = false;
        setBusy(false);
        setAsking(false);
      });
  };

  return (
    <section className="insp-section sk-section" data-testid="key-section" data-saved={saved ? "true" : "false"}>
      <h3>Key</h3>
      <div className="sk-status">
        <KeyRound size={13} />
        <span className={`badge ${saved ? "ok" : "warn"}`} data-testid="key-status">
          {saved ? "Saved" : "Missing"}
        </span>
        <span className="sk-where">{saved ? "on this computer, outside the project" : `Add the ${label} to deploy`}</span>
      </div>
      {(!saved || editing) && (
        <form className="sk-form" onSubmit={save}>
          <input
            className="insp-input mono"
            type="password"
            value={draft}
            placeholder={label}
            aria-label={label}
            autoComplete="off"
            spellCheck={false}
            data-testid="key-input"
            onChange={(e) => setDraft(e.target.value)}
          />
          <button type="submit" className="btn primary" disabled={busy || !draft.trim()} data-testid="key-save">
            Save
          </button>
        </form>
      )}
      {saved && !editing && (
        <div className="sk-actions">
          <button type="button" className="btn small" onClick={() => setEditing(true)} disabled={busy} data-testid="key-replace">
            Replace
          </button>
          <button type="button" className="btn small ghost" onClick={() => setAsking(true)} disabled={busy} data-testid="key-remove">
            Remove
          </button>
        </div>
      )}
      <NoticeSlot id={noticeId("service-keys", projectId)} />
      {error && (
        <p className="insp-error" role="alert">
          {error}
        </p>
      )}
      {asking && (
        <ConfirmDialog title={`Remove the ${label}?`} confirmLabel="Remove" busy={busy} onConfirm={remove} onClose={() => setAsking(false)}>
          It will be removed from this computer.
        </ConfirmDialog>
      )}
    </section>
  );
}
