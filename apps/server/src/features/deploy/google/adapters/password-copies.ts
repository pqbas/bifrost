import { readdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { holdsCloudSqlPassword, type TrackedEntry } from "../domain/cloud-sql-password.js";
import { PLAN_FILE } from "#server/features/deploy/domain/pipeline.js";
import type { PasswordCopies } from "../domain/ports.js";
import { SIMULATED_STATE_FILE } from "#server/features/deploy/adapters/simulated-terraform.js";
import { DEPLOY_DIR, RUNS_DIR, STATE_FILE } from "#server/features/deploy/adapters/workspace.js";
import { readZipEntries } from "#server/features/deploy/adapters/zip-entries.js";

type EntriesReader = (content: Buffer) => TrackedEntry[];

export interface CopyFormat {
  stateFile: string;
  readStateOrThrow: EntriesReader;
  readPlanOrThrow: EntriesReader;
}

export const COPY_KINDS = ["backup", "plans"] as const;
export type CopyKind = (typeof COPY_KINDS)[number];
export type RemoveCopy = (file: string, kind: CopyKind) => Promise<void>;

const removeCopy: RemoveCopy = (file) => rm(file, { force: true });

export const removeCopyExcept =
  (kept: readonly CopyKind[]): RemoveCopy =>
  async (file, kind) => {
    if (kept.includes(kind)) throw new Error("simulated failure");
    await removeCopy(file, kind);
  };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isMissing = (err: unknown): boolean => err instanceof Error && "code" in err && (err.code === "ENOENT" || err.code === "ENOTDIR");

function resourcesOf(state: unknown): Record<string, unknown>[] {
  if (!isRecord(state) || !Array.isArray(state.resources) || !state.resources.every(isRecord)) throw new Error("not a state");
  return state.resources;
}

const parse = (content: Buffer): unknown => JSON.parse(content.toString("utf8"));

const instanceHasPassword = (instance: unknown): boolean => isRecord(instance) && isRecord(instance.attributes) && Boolean(instance.attributes.password);

const terraformState: EntriesReader = (content) =>
  resourcesOf(parse(content)).map(({ type, name, instances }) => ({
    type: String(type),
    name: String(name),
    hasPassword: Array.isArray(instances) && instances.some(instanceHasPassword),
  }));

export const terraformCopies: CopyFormat = {
  stateFile: STATE_FILE,
  readStateOrThrow: terraformState,
  readPlanOrThrow: (content) => {
    const states = readZipEntries(content, ["tfstate", "tfstate-prev"]);
    if (!states.has("tfstate")) throw new Error("not a plan");
    return [...states.values()].flatMap(terraformState);
  },
};

const simulatedState = (state: unknown): TrackedEntry[] =>
  resourcesOf(state).map(({ address }) => {
    const [type = "", name = ""] = String(address).split(".");
    return { type, name, hasPassword: type === "google_sql_user" };
  });

export const simulatedCopies: CopyFormat = {
  stateFile: SIMULATED_STATE_FILE,
  readStateOrThrow: (content) => simulatedState(parse(content)),
  readPlanOrThrow: (content) => {
    const plan = parse(content);
    if (!isRecord(plan)) throw new Error("not a plan");
    return plan.prior_state === undefined ? [] : simulatedState(plan.prior_state);
  },
};

async function holdsPasswordOrIsUnreadable(file: string, read: EntriesReader): Promise<boolean> {
  try {
    return holdsCloudSqlPassword(read(await readFile(file)));
  } catch (err) {
    return !isMissing(err);
  }
}

async function runsFromOldest(folder: string): Promise<string[]> {
  const found = await readdir(join(folder, DEPLOY_DIR, RUNS_DIR), { withFileTypes: true }).catch((err: unknown) => {
    if (isMissing(err)) return [];
    throw new Error("Could not look for old copies of the Cloud SQL password in the deploy folder.");
  });
  return found
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
}

export class FilePasswordCopies implements PasswordCopies {
  constructor(
    private readonly format: CopyFormat,
    private readonly remove: RemoveCopy = removeCopy,
  ) {}

  async clean(folder: string): Promise<string[]> {
    const { stateFile, readStateOrThrow, readPlanOrThrow } = this.format;
    if (await holdsPasswordOrIsUnreadable(join(folder, DEPLOY_DIR, stateFile), readStateOrThrow)) return [];

    const failed: string[] = [];
    const cleanCopy = async (path: string, kind: CopyKind, read: EntriesReader): Promise<void> => {
      const file = join(folder, path);
      if (!(await holdsPasswordOrIsUnreadable(file, read))) return;
      await this.remove(file, kind).catch((err: unknown) => {
        if (!isMissing(err)) failed.push(path);
      });
    };
    await cleanCopy(`${DEPLOY_DIR}/${stateFile}.backup`, "backup", readStateOrThrow);
    for (const run of await runsFromOldest(folder)) await cleanCopy(`${DEPLOY_DIR}/${RUNS_DIR}/${run}/${PLAN_FILE}`, "plans", readPlanOrThrow);
    return failed;
  }
}
