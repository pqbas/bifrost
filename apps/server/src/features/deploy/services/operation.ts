import type { LogLevel, LogLine, StepId } from "@bifrost/shared";
import type { ServiceKeyStore } from "#server/features/service-keys/domain/model.js";
import type { OwnershipProof } from "../adoption/services/ownership-proof.js";
import type { DeployWorkspace, StoredRun, TerraformRunner } from "../domain/ports.js";
import type { DeployClouds } from "./deploy-clouds.js";

export interface Operation {
  projectId: string;
  folder: string;
  run: StoredRun;
  dir: string;
  abort: AbortController;
  step: StepId;
  firstError: string | null;
  errorOutsideDiagnostics: string | null;
  errorsOutsideDiagnostics: string[];
  diagnosticsFrom: number;
}

export interface PipelineHost {
  runner: TerraformRunner;
  workspace: DeployWorkspace;
  clouds: DeployClouds;
  keys?: ServiceKeyStore | undefined;
  proof: OwnershipProof | null;
  patch: (op: Operation, patch: Partial<StoredRun>) => Promise<void>;
  say: (op: Operation, level: LogLevel, text: string) => void;
  push: (op: Operation, lines: LogLine[]) => void;
  touch: (op: Operation) => void;
  stamp: () => string;
  recordForChecks: {
    accountKnown: (op: Operation) => Promise<void>;
    applyReached: (op: Operation) => Promise<void>;
    destroyed: (op: Operation) => Promise<void>;
  };
}

export const PAUSED = Symbol("paused until the person answers");
export type ErrorText = string;
export type StepOutcome = ErrorText | null | typeof PAUSED;

export const WAITING_FOR_REVIEW = "Bifrost: the plan is waiting for your review. Approve it to apply it, or discard it.";

export function forgetErrors(op: Operation): void {
  op.firstError = null;
  op.errorOutsideDiagnostics = null;
  op.errorsOutsideDiagnostics = [];
  op.diagnosticsFrom = op.run.diagnostics.length;
}
