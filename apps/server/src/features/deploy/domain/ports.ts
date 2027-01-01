import type { AwsTarget, CloudProvider, DeployRun, DeploySettings, Deployment, ExternalServiceId, GcpTarget, LogLine, TerraformFile } from "@bifrost/shared";
import type { CloudRecord, DeclaredResource, SavedCheck } from "../check/domain/model.js";
import type { SqlPasswordTarget } from "../google/domain/ports.js";
import type { AddressIndex } from "./addresses.js";

export type TerraformCommand =
  | { op: "init" }
  | { op: "validate" }
  | { op: "plan"; destroy: boolean; planFile: string }
  | { op: "apply"; planFile: string }
  | { op: "show-plan"; planFile: string }
  | { op: "show-state" };

/** Target of a run in each cloud, or null in a cloud it doesn't touch. */
export interface CloudTargets {
  aws: AwsTarget | null;
  gcp: GcpTarget | null;
}

export interface TerraformInvocation extends CloudTargets {
  projectId: string;
  cwd: string;
  signal: AbortSignal;
  onLine: (line: string) => void;
}

export interface TerraformResult {
  exitCode: number;
  stdout: string;
}

export interface TerraformRunner {
  run(command: TerraformCommand, invocation: TerraformInvocation): Promise<TerraformResult>;
}

export interface KeyTarget {
  /** Absent in runs written before Google Cloud, which stored every key in AWS. */
  cloud?: CloudProvider;
  nodeId: string;
  service: ExternalServiceId;
  output: string;
  keyLabel: string;
}

export interface StoredRun extends DeployRun {
  index: AddressIndex;
  keys?: KeyTarget[];
  sqlPasswords?: SqlPasswordTarget[];
  declared?: DeclaredResource[];
  stepsFilledIn?: true;
}

export interface RunHistory {
  runs: StoredRun[];
  unreadable: string[];
}

export interface DeployWorkspace {
  readSettings(folder: string): Promise<DeploySettings | null>;
  writeSettings(folder: string, settings: DeploySettings): Promise<void>;
  createRun(folder: string, runId: string, files: TerraformFile[]): Promise<string>;
  runDir(folder: string, runId: string): string;
  writeRun(folder: string, run: StoredRun): Promise<void>;
  latestRun(folder: string): Promise<StoredRun | null>;
  listRuns(folder: string): Promise<StoredRun[]>;
  readHistory(folder: string): Promise<RunHistory>;
  appendLog(folder: string, runId: string, lines: LogLine[]): Promise<void>;
  readLog(folder: string, runId: string): Promise<LogLine[]>;
  readDeployment(folder: string): Promise<Deployment | null>;
  writeDeployment(folder: string, deployment: Deployment): Promise<void>;
  keepLockFile(folder: string, runId: string): Promise<void>;
  writeAdoption(folder: string, runId: string, content: string): Promise<void>;
  readRunFiles(folder: string, runId: string): Promise<TerraformFile[]>;
  readCloudRecord(folder: string): Promise<CloudRecord | null>;
  writeCloudRecord(folder: string, record: CloudRecord): Promise<void>;
  readCloudCheck(folder: string): Promise<SavedCheck | null>;
  writeCloudCheck(folder: string, check: SavedCheck): Promise<void>;
  pruneRuns(folder: string, keep: number, alsoKeep: readonly string[]): Promise<void>;
}
