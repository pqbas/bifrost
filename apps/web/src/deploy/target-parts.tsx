import type { ReactElement, ReactNode } from "react";
import type { DeployStatusResponse } from "@bifrost/shared";
import type { DeploySnapshot, DeployStore, IdentityState } from "./store";

export interface TargetSectionProps {
  store: DeployStore;
  state: DeploySnapshot;
  status: DeployStatusResponse;
  /** Target being typed, or null while nobody has changed the saved one. */
  draft: string | null;
  onDraft: (draft: string) => void;
}

export const LOCKED_HINT = "Resources are deployed here. Destroy them to change it.";

export const withCurrent = (values: readonly string[], current: string): readonly string[] => (values.includes(current) ? values : [current, ...values]);

export function Identity<T>({ identity, onCheck, children }: { identity: IdentityState<T>; onCheck: () => void; children: (identity: T) => ReactNode }): ReactElement {
  if (identity.state === "ready") return <code>{children(identity.identity)}</code>;
  if (identity.state === "loading") return <span className="dp-muted">verifying…</span>;
  return (
    <>
      {identity.state === "error" && <span className="dp-err-text">{identity.message} </span>}
      <button type="button" className="link-btn" onClick={onCheck}>
        {identity.state === "error" ? "Check again" : "Verify"}
      </button>
    </>
  );
}

interface SelectProps {
  value: string;
  values: readonly string[];
  disabled: boolean;
  hint?: string | undefined;
  label: string;
  testId: string;
  onChange: (value: string) => void;
}

export function Select({ value, values, disabled, hint, label, testId, onChange }: SelectProps): ReactElement {
  return (
    <select className="dp-select" value={value} disabled={disabled} title={hint} aria-label={label} onChange={(e) => onChange(e.target.value)} data-testid={testId}>
      {values.map((v) => (
        <option key={v} value={v}>
          {v}
        </option>
      ))}
    </select>
  );
}
