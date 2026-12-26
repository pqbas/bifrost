const base = (projectId: string): string => `/api/projects/${projectId}/deploy`;

export const DEPLOY_API = {
  status: base,
  settings: (projectId: string) => `${base(projectId)}/settings`,
  profiles: (projectId: string) => `${base(projectId)}/profiles`,
  identity: (projectId: string) => `${base(projectId)}/identity`,
  start: (projectId: string) => `${base(projectId)}/start`,
  runs: (projectId: string) => `${base(projectId)}/runs`,
  runLog: (projectId: string, runId: string) => `${base(projectId)}/runs/${runId}/log`,
  approve: (projectId: string, runId: string) => `${base(projectId)}/runs/${runId}/approve`,
  cancel: (projectId: string, runId: string) => `${base(projectId)}/runs/${runId}/cancel`,
  discard: (projectId: string, runId: string) => `${base(projectId)}/runs/${runId}/discard`,
  events: (projectId: string) => `${base(projectId)}/events`,
} as const;

export const AWS_REGIONS = [
  "us-east-1",
  "us-east-2",
  "us-west-1",
  "us-west-2",
  "ca-central-1",
  "sa-east-1",
  "mx-central-1",
  "eu-west-1",
  "eu-west-2",
  "eu-west-3",
  "eu-central-1",
  "eu-north-1",
  "eu-south-2",
  "ap-south-1",
  "ap-northeast-1",
  "ap-northeast-2",
  "ap-southeast-1",
  "ap-southeast-2",
] as const;

export const DEFAULT_AWS_PROFILE = "default";
export const DEFAULT_AWS_REGION = "us-east-1";
export const AWS_REGION_PATTERN = /^[a-z]{2}(-gov)?-[a-z]+-\d$/;
export const AWS_PROFILE_PATTERN = /^[\w.@+-]{1,64}$/;

export type DeployKind = "deploy" | "destroy";
export type RunStatus = "running" | "review" | "succeeded" | "failed" | "cancelled" | "discarded";
export type StepId = "prepare" | "init" | "validate" | "plan" | "review" | "apply" | "outputs";
export type StepStatus = "pending" | "running" | "waiting" | "succeeded" | "failed" | "skipped" | "cancelled";
export type ChangeAction = "create" | "update" | "delete" | "replace";
export type ResourceStatus = "pending" | "running" | "done" | "failed";

export interface AwsTarget {
  profile: string;
  region: string;
}

export interface DeploySettings extends AwsTarget {
  reviewPlan: boolean;
}

export interface RunStep {
  id: StepId;
  status: StepStatus;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface AwsIdentity {
  account: string;
  arn: string;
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
  plan: PlanSummary | null;
  diagnostics: RunDiagnostic[];
  outputs: DeployedOutput[];
  error: string | null;
  cancelRequested: boolean;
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
  updatedAt: string;
  resources: DeployedResource[];
  outputs: DeployedOutput[];
}

export interface DeployStatusResponse {
  settings: DeploySettings;
  run: DeployRun | null;
  deployment: Deployment | null;
  busy: boolean;
  simulated: boolean;
}

export interface DeployProfilesResponse {
  profiles: string[];
}

export const DESTROY_CONFIRMATION = "destruir";

export interface DeployStartRequest {
  kind: DeployKind;
  account: string;
  confirm?: string;
}

export type UpdateDeploySettingsRequest = DeploySettings;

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

export function maskAccount(account: string): string {
  if (!account) return "";
  return account.length <= 4 ? account : `••••${account.slice(-4)}`;
}

export const maskAccountIds = (text: string): string => text.replace(/(?<!\d)\d{12}(?!\d)/g, maskAccount);

export function principalOf(arn: string): string {
  const tail = arn.split(":").slice(5).join(":");
  return tail.replace(/^assumed-role\//, "rol ").replace(/^user\//, "usuario ");
}

export interface RunTally {
  created: number;
  changed: number;
  destroyed: number;
  failed: number;
}

export function runTally(run: DeployRun): RunTally {
  const tally: RunTally = { created: 0, changed: 0, destroyed: 0, failed: 0 };
  for (const r of run.plan?.resources ?? []) {
    if (r.status === "failed") tally.failed++;
    if (r.status !== "done") continue;
    if (r.action === "create") tally.created++;
    else if (r.action === "update") tally.changed++;
    else if (r.action === "delete") tally.destroyed++;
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

const ACTION_WEIGHT: Record<ChangeAction, number> = { update: 1, create: 2, delete: 3, replace: 4 };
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
