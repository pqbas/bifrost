import { useRef, useState, type ReactElement } from "react";
import { maskAccountIds, type DeployRun, type LogLine, type PlannedResource, type RunStep, type StepStatus } from "@bifrost/shared";
import { PlanResources } from "./PlanResources";
import { linesByStep, stepElapsed, stepTitle } from "./run-format";

interface Props {
  run: DeployRun;
  lines: LogLine[];
  now: number;
  labels: ReadonlyMap<string, string>;
}

const STATUS_LABEL: Record<StepStatus, string> = {
  pending: "Pendiente",
  running: "En curso",
  waiting: "Esperando",
  succeeded: "Listo",
  failed: "Falló",
  skipped: "Omitido",
  cancelled: "Cancelado",
};

const opensByItself = (status: StepStatus): boolean => status === "running" || status === "failed" || status === "waiting";

function StepIcon({ status }: { status: StepStatus }): ReactElement {
  return <span className={`pl-icon pl-${status}`} aria-label={STATUS_LABEL[status]} role="img" />;
}

function applyProgress(resources: PlannedResource[]): string | null {
  if (!resources.some((r) => r.status !== null)) return null;
  const done = resources.filter((r) => r.status === "done").length;
  return `${done}/${resources.length}`;
}

function LogView({ lines, raw, live }: { lines: LogLine[]; raw: boolean; live: boolean }): ReactElement {
  const stick = useRef(true);
  return (
    <div
      className="pl-log"
      data-testid="pipeline-log"
      onScroll={(e) => {
        const el = e.currentTarget;
        stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
      }}
      ref={(el) => {
        if (el && stick.current) el.scrollTop = el.scrollHeight;
      }}
    >
      {lines.length === 0 ? (
        <div className="pl-line pl-empty">{live ? "Esperando salida…" : "Sin salida."}</div>
      ) : (
        lines.map((l, i) => (
          <div key={i} className={`pl-line lv-${l.level}${/Still \w+\.\.\./.test(l.text) ? " lv-progress" : ""}`}>
            <span className="pl-num">{i + 1}</span>
            <span className="pl-text">{maskAccountIds(raw ? (l.raw ?? l.text) : l.text) || " "}</span>
          </div>
        ))
      )}
    </div>
  );
}

function StepRow({
  run,
  step,
  lines,
  now,
  open,
  onToggle,
  labels,
}: {
  run: DeployRun;
  step: RunStep;
  lines: LogLine[];
  now: number;
  open: boolean;
  onToggle: () => void;
  labels: ReadonlyMap<string, string>;
}): ReactElement {
  const [raw, setRaw] = useState(false);
  const elapsed = stepElapsed(step, now);
  const hasRaw = lines.some((l) => l.raw);
  const progress = step.id === "apply" && run.plan ? applyProgress(run.plan.resources) : null;
  const showPlan = (step.id === "review" || step.id === "plan") && run.plan && run.plan.resources.length > 0 && (step.id === "review" || !run.steps.some((s) => s.id === "review"));
  const firstError = step.status === "failed" ? (lines.find((l) => l.level === "error")?.text ?? run.error) : null;
  return (
    <li className={`pl-step st-${step.status}${open ? " open" : ""}`} data-testid={`step-${step.id}`} data-status={step.status}>
      <button className="pl-head" onClick={onToggle} aria-expanded={open} disabled={step.status === "pending" && lines.length === 0}>
        <span className={`pl-caret${open ? " open" : ""}`} aria-hidden="true" />
        <StepIcon status={step.status} />
        <span className="pl-title">
          <span className="pl-name">{stepTitle(step.id, run.kind)}</span>
          {step.status === "failed" && firstError && !open && <span className="pl-hint">{maskAccountIds(firstError)}</span>}
        </span>
        {progress && <span className="pl-progress">{progress}</span>}
        <span className="pl-time">{step.status === "skipped" ? "omitido" : step.status === "pending" ? "" : elapsed}</span>
      </button>
      {open && (
        <div className="pl-body">
          {showPlan && run.plan && <PlanResources plan={run.plan} labels={labels} />}
          {hasRaw && (
            <div className="pl-tools">
              <label className="pl-raw">
                <input type="checkbox" checked={raw} onChange={(e) => setRaw(e.target.checked)} data-testid={`step-${step.id}-raw`} />
                Salida cruda (JSON)
              </label>
            </div>
          )}
          <LogView lines={lines} raw={raw} live={step.status === "running"} />
        </div>
      )}
    </li>
  );
}

export function Pipeline({ run, lines, now, labels }: Props): ReactElement {
  const [overrides, setOverrides] = useState<Readonly<Record<string, boolean>>>({});
  const grouped = linesByStep(lines);
  return (
    <ol className="pl" data-testid="pipeline">
      {run.steps.map((step) => {
        const key = `${run.id}:${step.id}:${step.status}`;
        const open = overrides[key] ?? opensByItself(step.status);
        return (
          <StepRow
            key={`${run.id}:${step.id}`}
            run={run}
            step={step}
            lines={grouped.get(step.id) ?? []}
            now={now}
            open={open}
            onToggle={() => setOverrides((o) => ({ ...o, [key]: !open }))}
            labels={labels}
          />
        );
      })}
    </ol>
  );
}
