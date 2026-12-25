import type { AwsIdentity, AwsTarget, DeployRun, DeploySettings, Deployment, LogLine, TerraformFile } from "@bifrost/shared";
import type { AddressIndex } from "./addresses.js";

export type TerraformCommand =
  | { op: "init" }
  | { op: "validate" }
  | { op: "plan"; destroy: boolean; planFile: string }
  | { op: "apply"; planFile: string }
  | { op: "show-plan"; planFile: string }
  | { op: "show-state" };

export interface TerraformInvocation {
  cwd: string;
  aws: AwsTarget;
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

export interface AwsAccounts {
  profiles(): Promise<string[]>;
  identity(target: AwsTarget): Promise<AwsIdentity>;
}

export interface StoredRun extends DeployRun {
  index: AddressIndex;
}

export interface DeployWorkspace {
  readSettings(folder: string): Promise<DeploySettings | null>;
  writeSettings(folder: string, settings: DeploySettings): Promise<void>;
  createRun(folder: string, runId: string, files: TerraformFile[]): Promise<string>;
  runDir(folder: string, runId: string): string;
  writeRun(folder: string, run: StoredRun): Promise<void>;
  latestRun(folder: string): Promise<StoredRun | null>;
  listRuns(folder: string): Promise<StoredRun[]>;
  appendLog(folder: string, runId: string, lines: LogLine[]): Promise<void>;
  readLog(folder: string, runId: string): Promise<LogLine[]>;
  readDeployment(folder: string): Promise<Deployment | null>;
  writeDeployment(folder: string, deployment: Deployment): Promise<void>;
  keepLockFile(folder: string, runId: string): Promise<void>;
  pruneRuns(folder: string, keep: number): Promise<void>;
}
