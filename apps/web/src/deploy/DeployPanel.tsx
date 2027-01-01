import type { ReactElement } from "react";
import { maskAccountIds, runTally, type DeployRun, type DeployedOutput, type Deployment, type LogLine } from "@bifrost/shared";
import { Callout } from "../design/Callout";
import { PanelHeader } from "../shell/Shell";
import { NoticeSlot } from "../notices/Notices";
import { noticeId } from "../notices/store";
import { AdoptionNotice } from "./AdoptionNotice";
import { Pipeline } from "./Pipeline";
import { deploymentPlace, runPlace, targetPlace } from "./places";
import { isLive, runElapsed, runStatusText, runWhen, useNow } from "./run-format";
import type { DeploySnapshot, DeployStore } from "./store";

interface Props {
  projectId: string;
  store: DeployStore;
  state: DeploySnapshot;
  labels: ReadonlyMap<string, string>;
  onDeploy: () => void;
  /** Set while the diagram has something that can't be deployed: the deploy button then only points at it. */
  blockedReason: string | null;
  onDestroy: () => void;
  onClose: () => void;
}

const TONE: Record<DeployRun["status"], string> = { running: "run", review: "wait", succeeded: "ok", failed: "bad", cancelled: "bad", discarded: "idle" };

function Outputs({ outputs, labels }: { outputs: DeployedOutput[]; labels: ReadonlyMap<string, string> }): ReactElement {
  return (
    <ul className="dp-outputs" data-testid="deploy-outputs">
      {outputs.map((o) => (
        <li key={o.name}>
          <span className="dp-out-name">
            {o.nodeIds.length ? `${o.nodeIds.map((id) => labels.get(id) ?? id).join(", ")} · ` : ""}
            {o.name}
          </span>
          {o.sensitive ? (
            <span className="dp-out-value dp-muted">(sensitive, hidden)</span>
          ) : /^https?:\/\//.test(o.value) ? (
            <a className="dp-out-value" href={o.value} target="_blank" rel="noreferrer">
              {maskAccountIds(o.value)}
            </a>
          ) : (
            <span className="dp-out-value">{maskAccountIds(o.value)}</span>
          )}
        </li>
      ))}
    </ul>
  );
}

function Summary({ run, labels }: { run: DeployRun; labels: ReadonlyMap<string, string> }): ReactElement | null {
  const tally = runTally(run);
  const applied = run.steps.find((s) => s.id === "apply");
  if (run.status === "running" || run.status === "review") return null;
  if (run.status !== "succeeded" && (!applied || applied.status === "skipped" || applied.status === "pending")) return null;
  const destroy = run.kind === "destroy";
  const nothing = run.plan?.resources.length === 0;
  return (
    <section className={`dp-summary ${run.status === "succeeded" ? "ok" : "bad"}`} data-testid="deploy-summary">
      <div className="dp-summary-head">
        <strong>
          {run.status === "succeeded"
            ? nothing
              ? "No changes"
              : destroy
                ? "Infrastructure destroyed"
                : "Infrastructure created"
            : "Partially applied"}
        </strong>
        <span className="dp-muted">in {runElapsed(run, Date.now())}</span>
      </div>
      <div className="dp-tally">
        {tally.created > 0 && (
          <span className="add">
            <strong>{tally.created}</strong> created
          </span>
        )}
        {tally.adopted > 0 && (
          <span className="adopt">
            <strong>{tally.adopted}</strong> adopted
          </span>
        )}
        {tally.changed > 0 && (
          <span className="change">
            <strong>{tally.changed}</strong> changed
          </span>
        )}
        {tally.destroyed > 0 && (
          <span className="destroy">
            <strong>{tally.destroyed}</strong> destroyed
          </span>
        )}
        {tally.failed > 0 && (
          <span className="destroy">
            <strong>{tally.failed}</strong> failed
          </span>
        )}
      </div>
      {run.outputs.length > 0 && <Outputs outputs={run.outputs} labels={labels} />}
    </section>
  );
}

function RunCard({
  run,
  lines,
  labels,
  store,
  pending,
  past,
}: {
  run: DeployRun;
  lines: LogLine[];
  labels: ReadonlyMap<string, string>;
  store: DeployStore;
  pending: boolean;
  past: boolean;
}): ReactElement {
  const now = useNow(isLive(run));
  return (
    <section className="dp-section" data-testid="deploy-run">
      <div className="dp-run-head">
        <div className="dp-run-title">
          {run.kind === "destroy" ? "Destroy" : "Deploy"}
          <span className="dp-run-meta">
            {runWhen(run)} · {runPlace(run)}
          </span>
        </div>
        <span className={`dp-pill ${TONE[run.status]}`} data-testid="deploy-run-status">
          {run.status === "running" && <span className="dp-pill-spin" aria-hidden="true" />}
          {runStatusText(run)}
          {run.status === "running" || run.finishedAt ? ` · ${runElapsed(run, now || Date.now())}` : ""}
        </span>
      </div>
      {!past && run.status === "running" && (
        <div className="dp-actions">
          <button className="btn danger small" onClick={() => store.cancel(run.id)} disabled={run.cancelRequested || pending} data-testid="deploy-cancel">
            {run.cancelRequested ? "Cancelling…" : "Cancel"}
          </button>
        </div>
      )}
      {!past && run.status === "review" && (
        <div className="dp-actions">
          <button className={`btn ${run.kind === "destroy" ? "danger" : "primary"} small`} onClick={() => store.approve(run.id)} disabled={pending} data-testid="deploy-approve">
            {run.kind === "destroy" ? "Approve and destroy" : "Approve and apply"}
          </button>
          <button className="btn small" onClick={() => store.discard(run.id)} disabled={pending} data-testid="deploy-discard">
            Discard
          </button>
        </div>
      )}
      <Pipeline run={run} lines={lines} now={now} labels={labels} />
      {run.adoption ? <AdoptionNotice adoption={run.adoption} /> : null}
      {run.error && run.status !== "succeeded" && (
        <Callout tone="error" stack role="alert" data-testid="deploy-errors">
          <strong className="callout-title">{run.status === "cancelled" ? "Cancelled" : run.status === "discarded" ? "Discarded" : "Error"}</strong>
          <div>{run.error}</div>
        </Callout>
      )}
      <Summary run={run} labels={labels} />
    </section>
  );
}

interface CloudProps {
  deployment: Deployment | null;
  labels: ReadonlyMap<string, string>;
  busy: boolean;
  showOutputs: boolean;
  onDestroy: () => void;
}

function Cloud({ deployment, labels, busy, showOutputs, onDestroy }: CloudProps): ReactElement | null {
  const resources = deployment?.resources ?? [];
  if (!deployment || resources.length === 0) return null;
  return (
    <section className="dp-section" data-testid="deploy-current">
      <div className="dp-section-title">In the cloud</div>
      <div className="dp-box solid">
        <div className="dp-cloud-head">
          <span>
            {resources.length} {resources.length === 1 ? "resource" : "resources"} · {deploymentPlace(deployment)}
          </span>
          <button className="btn danger small" onClick={onDestroy} disabled={busy} data-testid="deploy-destroy">
            Destroy…
          </button>
        </div>
        {showOutputs && deployment.outputs.length > 0 && <Outputs outputs={deployment.outputs} labels={labels} />}
      </div>
    </section>
  );
}

function History({ runs, currentId, store }: { runs: DeployRun[]; currentId: string | null; store: DeployStore }): ReactElement | null {
  const older = runs.filter((r) => r.id !== currentId);
  if (!older.length) return null;
  return (
    <section className="dp-section" data-testid="deploy-history">
      <div className="dp-section-title">Previous runs</div>
      <ul className="dp-history">
        {older.map((r) => (
          <li key={r.id}>
            <button className="dp-history-row" onClick={() => store.openPast(r.id)} data-testid="deploy-history-run">
              <span className={`dp-dot ${TONE[r.status]}`} aria-hidden="true" />
              <span className="dp-history-kind">{r.kind === "destroy" ? "Destroy" : "Deploy"}</span>
              <span className="dp-muted">{runWhen(r)}</span>
              <span className="dp-history-status">{runStatusText(r)}</span>
              <span className="dp-muted">{r.finishedAt ? runElapsed(r, 0) : ""}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function DeployPanel({ projectId, store, state, labels, onDeploy, blockedReason, onDestroy, onClose }: Props): ReactElement {
  const status = state.status;
  const run = status?.run ?? null;
  const busy = status?.busy ?? false;
  const past = state.past;
  const pastRun = past ? state.history.find((r) => r.id === past.runId) ?? null : null;
  const lines = run && state.log.runId === run.id ? state.log.lines : [];

  return (
    <aside className="dp-panel" aria-label="Deploy" data-testid="deploy-panel">
      <PanelHeader
        title="Runs"
        meta={!status ? "connecting…" : targetPlace(status)}
        onClose={onClose}
        closeLabel="Close deploy panel"
      />
      <div className="dp-scroll">
        <NoticeSlot id={noticeId("deploy-status", projectId)} />
        <NoticeSlot id={noticeId("run-history", projectId)} />
        {state.error && (
          <Callout tone="error" role="alert" data-testid="deploy-request-error">
            {state.error}
          </Callout>
        )}
        {past ? (
          <>
            <button className="link-btn dp-back" onClick={() => store.closePast()} data-testid="deploy-history-back">
              ‹ Back to latest run
            </button>
            {past.state === "loading" && <div className="dp-muted">Loading log…</div>}
            {past.state === "error" && <div className="dp-err-text">{past.message}</div>}
            {past.state === "ready" && pastRun && (
              <RunCard key={pastRun.id} run={pastRun} lines={past.lines} labels={labels} store={store} pending={state.pending} past />
            )}
          </>
        ) : run ? (
          <RunCard key={run.id} run={run} lines={lines} labels={labels} store={store} pending={state.pending} past={false} />
        ) : (
          <section className="dp-empty" data-testid="deploy-empty">
            <p>No runs yet</p>
            {blockedReason && (
              <p className="dp-blocked" role="alert" data-testid="deploy-blocked">
                {blockedReason}
              </p>
            )}
            <button
              className={`btn primary${blockedReason ? " blocked" : ""}`}
              onClick={onDeploy}
              disabled={!status || busy}
              aria-disabled={blockedReason ? true : undefined}
              title={blockedReason ? "Show the connections blocking the deploy" : undefined}
              data-testid="deploy-empty-start"
            >
              {blockedReason ? "Show connections" : "Deploy"}
            </button>
          </section>
        )}
        {!past && <Cloud deployment={status?.deployment ?? null} labels={labels} busy={busy || state.pending} showOutputs={!(run?.status === "succeeded" && run.outputs.length > 0)} onDestroy={onDestroy} />}
        {!past && <History runs={state.history} currentId={run?.id ?? null} store={store} />}
      </div>
    </aside>
  );
}
