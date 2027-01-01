import type { Deployment, DeploySettings, Diagram, LogLevel, PlanSummary } from "@bifrost/shared";
import type { Confirmation } from "../domain/cloud-rules.js";
import type { StoredRun } from "../domain/ports.js";

/** What the person confirmed and what was deployed when the run started. */
export interface StartContext {
  confirmation: Confirmation;
  deployment: Deployment | null;
  fileCount: number;
}

/** What a cloud sees of the run in progress. */
export interface RunWork {
  projectId: string;
  folder: string;
  run: StoredRun;
  signal: AbortSignal;
  say: (level: LogLevel, text: string) => void;
}

export interface SecretStore {
  put(secret: string, value: string, keyLabel: string): Promise<void>;
  /** Name of the secret as the log shows it. */
  shown(secret: string): string;
}

export type RunTarget = Pick<StoredRun, "profile" | "region" | "gcp">;
export type DeployedTarget = Pick<Deployment, "account" | "region" | "profile" | "gcp">;

/** The part of a run that each cloud supplies. A step that a cloud doesn't have is absent. */
export interface DeployCloud {
  /** Checks the target before the run exists and gives the fields the run records. */
  startRun(settings: DeploySettings, context: Omit<StartContext, "fileCount">): Promise<Partial<RunTarget>>;
  /** Checks, on approval, that the target is still the confirmed one. */
  recheck(run: StoredRun, settings: DeploySettings): Promise<void>;
  /** Work of its own that a deploy leaves for after the apply. Empty when there is none. */
  runWork?(diagram: Diagram): Partial<Pick<StoredRun, "sqlPasswords">>;
  prepare(work: RunWork, context: StartContext): Promise<Partial<StoredRun>>;
  planNotices?(run: StoredRun, plan: PlanSummary): string[];
  secretManager: string;
  /** Null when this server or this run can't store keys in the cloud. */
  secretStore(run: StoredRun): SecretStore | null;
  /** Runs after its keys are stored. Gives the error, or null. */
  afterKeys?(work: RunWork): Promise<string | null>;
  /** Runs at the end of every run, whatever its clouds are. Gives the error, or null. */
  cleanUp?(folder: string): Promise<string | null>;
  /** `errors` are the full texts of the errors of the failed step. Gives the text to show instead of `error`, or null. */
  explainFailure?(run: StoredRun, error: string, errors: readonly string[]): string | null;
  deployedTarget(run: StoredRun): Partial<DeployedTarget>;
  /** A plan that waits for approval counts as busy. */
  busyInReview: boolean;
}
