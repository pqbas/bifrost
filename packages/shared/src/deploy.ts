import type { RunAdoption } from "./deploy/adoption.js";
import type { AwsTarget } from "./deploy/aws/target.js";
import type { GcpIdentity, GcpTarget } from "./deploy/google/target.js";
import type { ProjectStack } from "./deploy/stack.js";
import type { DeploySync } from "./deploy/sync.js";
import type { CloudProvider } from "./providers.js";

export * from "./deploy/adoption.js";
export * from "./deploy/aws/adoption.js";
export * from "./deploy/aws/target.js";
export * from "./deploy/google/adoption.js";
export * from "./deploy/google/billing.js";
export * from "./deploy/google/lock.js";
export * from "./deploy/google/target.js";
export * from "./deploy/stack.js";
export * from "./deploy/sync.js";

const base = (projectId: string): string => `/api/projects/${projectId}/deploy`;

export const DEPLOY_API = {
  status: base,
  settings: (projectId: string) => `${base(projectId)}/settings`,
  profiles: (projectId: string) => `${base(projectId)}/profiles`,
  identity: (projectId: string) => `${base(projectId)}/identity`,
  gcpProjects: (projectId: string) => `${base(projectId)}/gcp/projects`,
  gcpIdentity: (projectId: string) => `${base(projectId)}/gcp/identity`,
  gcpBilling: (projectId: string) => `${base(projectId)}/gcp/billing`,
  check: (projectId: string) => `${base(projectId)}/check`,
  start: (projectId: string) => `${base(projectId)}/start`,
  runs: (projectId: string) => `${base(projectId)}/runs`,
  runLog: (projectId: string, runId: string) => `${base(projectId)}/runs/${runId}/log`,
  approve: (projectId: string, runId: string) => `${base(projectId)}/runs/${runId}/approve`,
  cancel: (projectId: string, runId: string) => `${base(projectId)}/runs/${runId}/cancel`,
  discard: (projectId: string, runId: string) => `${base(projectId)}/runs/${runId}/discard`,
  events: (projectId: string) => `${base(projectId)}/events`,
} as const;

export type DeployKind = "deploy" | "destroy";
export type RunStatus = "running" | "review" | "succeeded" | "failed" | "cancelled" | "discarded";
export type StepId = "prepare" | "init" | "validate" | "plan" | "review" | "apply" | "outputs" | "keys";
export type StepStatus = "pending" | "running" | "waiting" | "succeeded" | "failed" | "skipped" | "cancelled";
export type ChangeAction = "create" | "update" | "delete" | "replace" | "adopt";
export type ResourceStatus = "pending" | "running" | "done" | "failed";

export interface DeploySettings extends AwsTarget {
  /** Null until a person chooses a Google Cloud project. */
  gcp: GcpTarget | null;
  reviewPlan: boolean;
}

export interface RunStep {
  id: StepId;
  status: StepStatus;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface PlannedResource {
  address: string;
  type: string;
  action: ChangeAction;
  nodeIds: string[];
  edgeIds: string[];
  status: ResourceStatus | null;
}

export interface PlanSummary {
  add: number;
  change: number;
  destroy: number;
  adopt?: number;
  resources: PlannedResource[];
}

export interface RunDiagnostic {
  severity: "error" | "warning";
  summary: string;
  detail: string;
  address: string | null;
}

export interface DeployRun {
  id: string;
  kind: DeployKind;
  status: RunStatus;
  steps: RunStep[];
  createdAt: string;
  updatedAt: string;
  finishedAt: string | null;
  profile: string;
  region: string;
  account: string;
  arn: string;
  /** Targets of the run, `aws` first. The AWS fields are empty when it is not one of them. */
  clouds: CloudProvider[];
  gcp: GcpIdentity | null;
  plan: PlanSummary | null;
  diagnostics: RunDiagnostic[];
  outputs: DeployedOutput[];
  error: string | null;
  cancelRequested: boolean;
  adoption: RunAdoption | null;
}

export interface DeployedResource {
  address: string;
  type: string;
  nodeIds: string[];
  edgeIds: string[];
}

export interface DeployedOutput {
  name: string;
  value: string;
  sensitive: boolean;
  nodeIds: string[];
}

export interface Deployment {
  account: string;
  region: string;
  profile: string;
  /** Where its Google resources are, or null when none is tracked. */
  gcp: GcpIdentity | null;
  updatedAt: string;
  resources: DeployedResource[];
  outputs: DeployedOutput[];
}

export interface DeployStatusResponse {
  settings: DeploySettings;
  run: DeployRun | null;
  deployment: Deployment | null;
  /** Clouds that a deploy or a destroy would touch right now. */
  targets: Record<DeployKind, CloudProvider[]>;
  busy: boolean;
  simulated: boolean;
  sync: DeploySync;
  stack: ProjectStack;
}

export interface DeployProfilesResponse {
  profiles: string[];
}

export const DESTROY_CONFIRMATION = "destroy";

export interface DeployStartRequest {
  kind: DeployKind;
  /** Confirmed AWS account. Only when AWS is a target. */
  account?: string;
  /** Confirmed Google Cloud target. Only when Google Cloud is a target. */
  gcp?: GcpIdentity;
  confirm?: string;
}

/** `gcp` omitted keeps the saved value and null clears it. */
export type UpdateDeploySettingsRequest = Omit<DeploySettings, "gcp"> & Partial<Pick<DeploySettings, "gcp">>;

export type LogLevel = "info" | "ok" | "warn" | "error" | "note";

export interface LogLine {
  step: StepId;
  text: string;
  level: LogLevel;
  raw?: string;
}

export interface DeployLogEvent {
  runId: string;
  lines: LogLine[];
  reset?: boolean;
}

export interface DeployRunsResponse {
  runs: DeployRun[];
}

export interface DeployRunLogResponse {
  runId: string;
  lines: LogLine[];
}

export interface RunTally {
  created: number;
  changed: number;
  destroyed: number;
  adopted: number;
  failed: number;
}

export function runTally(run: DeployRun): RunTally {
  const tally: RunTally = { created: 0, changed: 0, destroyed: 0, adopted: 0, failed: 0 };
  for (const r of run.plan?.resources ?? []) {
    if (r.status === "failed") tally.failed++;
    if (r.status !== "done") continue;
    if (r.action === "create") tally.created++;
    else if (r.action === "update") tally.changed++;
    else if (r.action === "delete") tally.destroyed++;
    else if (r.action === "adopt") tally.adopted++;
    else {
      tally.created++;
      tally.destroyed++;
    }
  }
  return tally;
}

export type DeployEventName = "status" | "log";

export type BlockDeployMark =
  | { phase: "plan"; action: ChangeAction }
  | { phase: "apply"; status: ResourceStatus; kind: DeployKind };

const ACTION_WEIGHT: Record<ChangeAction, number> = { update: 1, adopt: 2, create: 3, delete: 4, replace: 5 };
const STATUS_WEIGHT: Record<ResourceStatus, number> = { done: 1, pending: 2, running: 3, failed: 4 };

export function blockDeployMarks(run: DeployRun | null): Map<string, BlockDeployMark> {
  const marks = new Map<string, BlockDeployMark>();
  if (!run?.plan || run.status === "discarded") return marks;
  const applying = run.plan.resources.some((r) => r.status !== null);
  for (const r of run.plan.resources) {
    for (const id of [...r.nodeIds, ...r.edgeIds]) {
      const current = marks.get(id);
      if (applying) {
        const status = r.status ?? "pending";
        if (current?.phase === "apply" && STATUS_WEIGHT[current.status] >= STATUS_WEIGHT[status]) continue;
        marks.set(id, { phase: "apply", status, kind: run.kind });
      } else {
        if (current?.phase === "plan" && ACTION_WEIGHT[current.action] >= ACTION_WEIGHT[r.action]) continue;
        marks.set(id, { phase: "plan", action: r.action });
      }
    }
  }
  return marks;
}
