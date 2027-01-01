import { useId, useRef, useState, type ReactElement } from "react";
import { GCP_PROJECT_PATTERN, GCP_REGIONS, SUGGESTED_GCP_REGION } from "@bifrost/shared";
import { isLocked } from "../target-cloud";
import { Identity, LOCKED_HINT, Select, withCurrent, type TargetSectionProps } from "../target-parts";
import { BillingWarning } from "./BillingWarning";
import { isUnsavedProject } from "./target";

export function GoogleTargetSection({ store, state, status, draft, onDraft }: TargetSectionProps): ReactElement {
  const listId = useId();
  const { settings } = status;
  const saved = settings.gcp;
  // Nothing is saved until there is a project, so the region waits here.
  const [firstRegion, setFirstRegion] = useState<string>(SUGGESTED_GCP_REGION);
  const region = saved?.region ?? firstRegion;
  const locked = isLocked(status, "gcp");
  const projects = state.gcpProjects;
  const typed = draft?.trim() ?? "";
  const invalid = isUnsavedProject(draft, status) && typed !== "" && !GCP_PROJECT_PATTERN.test(typed);
  const saving = useRef<string | null>(null);

  const save = (project: string): void => {
    if (project === saved?.project || project === saving.current || !GCP_PROJECT_PATTERN.test(project)) return;
    saving.current = project;
    void store.updateSettings({ ...settings, gcp: { project, region } }).then(() => {
      if (saving.current === project) saving.current = null;
    });
  };
  const type = (value: string): void => {
    onDraft(value);
    if (projects.some((p) => p.id === value)) save(value);
  };
  const chooseRegion = (next: string): void => (saved ? void store.updateSettings({ ...settings, gcp: { ...saved, region: next } }) : setFirstRegion(next));

  return (
    <section className="dp-target" aria-label="Google Cloud" data-testid="deploy-target-gcp">
      <h3 className="dp-target-title">Google Cloud</h3>
      <dl className="dp-confirm-table" data-testid="deploy-confirm-gcp">
        <dt>Account</dt>
        <dd data-testid="deploy-confirm-gcp-account">
          <Identity
            identity={state.identities.gcp}
            onCheck={() => store.verify("gcp")}
          >
            {({ account }) => account}
          </Identity>
        </dd>
        <dt>Project</dt>
        <dd>
          <input
            className="dp-input"
            list={listId}
            value={draft ?? saved?.project ?? ""}
            placeholder="project-id"
            disabled={status.busy || locked}
            title={locked ? LOCKED_HINT : undefined}
            aria-label="Google Cloud project"
            aria-invalid={invalid}
            autoComplete="off"
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            onChange={(e) => type(e.target.value)}
            onBlur={() => save(typed)}
            onKeyDown={(e) => {
              if (e.key === "Enter") save(typed);
            }}
            data-testid="deploy-gcp-project"
          />
          <datalist id={listId}>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </datalist>
          {invalid && <span className="dp-err-text">Use the project id, like shop-dev-123.</span>}
        </dd>
        <dt>Region</dt>
        <dd>
          <Select
            label="Google Cloud region"
            value={region}
            values={withCurrent(GCP_REGIONS, region)}
            disabled={status.busy || state.pending || locked}
            hint={locked ? LOCKED_HINT : undefined}
            testId="deploy-gcp-region"
            onChange={chooseRegion}
          />
        </dd>
      </dl>
      {!isUnsavedProject(draft, status) && state.gcpBilling?.billing === "missing" && <BillingWarning project={state.gcpBilling.project} />}
    </section>
  );
}
