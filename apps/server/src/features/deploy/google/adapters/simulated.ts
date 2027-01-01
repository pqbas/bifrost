import { SUGGESTED_GCP_REGION, type CloudProvider, type GcpBilling, type GcpIdentity, type GcpProject, type GcpProjectsResponse, type GcpTarget } from "@bifrost/shared";
import { sleep } from "#server/shared/abort.js";
import type { SimulatedCloud } from "#server/features/deploy/adapters/simulated-cloud.js";
import { SimulatedSecrets } from "#server/features/deploy/adapters/simulated-secrets.js";
import { isRecord } from "#server/features/deploy/check/domain/json.js";
import { googleErrors } from "../domain/errors.js";
import type { CloudSqlPasswords, GoogleAccounts, GoogleSecretValues } from "../domain/ports.js";
import { SimulatedCloudSqlPasswords, type SimulatedSqlStore, type SqlPasswordFailure } from "./simulated-cloud-sql.js";

export const GCLOUD_STATES = ["ready", "other-account", "missing", "logged-out", "no-access", "check-failed"] as const;
export type GcloudState = (typeof GCLOUD_STATES)[number];

export const gcloudStateOf = (value: string | undefined): GcloudState => GCLOUD_STATES.find((s) => s === value?.trim()) ?? "ready";

const SIMULATED_PROJECTS: readonly GcpProject[] = [
  { id: "sandbox-project", name: "Sandbox project" },
  { id: "simulated-project", name: "Simulated project" },
];

export interface SimulatedGoogleOptions {
  state?: GcloudState;
  /** Read again on every check, so the login can change while the server runs. Wins over `state`. */
  stateFile?: string | null;
  binary?: string;
  cloud?: SimulatedCloud;
}

export class SimulatedGoogle implements GoogleAccounts {
  constructor(private readonly options: SimulatedGoogleOptions = {}) {}

  async projects(): Promise<GcpProjectsResponse> {
    const state = await this.signedIn();
    if (state === "check-failed") throw googleErrors.checkFailed("simulated failure");
    return { account: this.accountIn(state), projects: await this.projectsIn(state) };
  }

  async identity(target: GcpTarget | null): Promise<GcpIdentity> {
    const state = await this.signedIn();
    if (!target) throw googleErrors.targetMissing();
    if (state === "check-failed") throw googleErrors.checkFailed("simulated failure");
    const account = this.accountIn(state);
    if (!(await this.projectsIn(state)).some((p) => p.id === target.project)) throw googleErrors.projectInaccessible(account, target.project);
    return { account, project: target.project, region: target.region };
  }

  async billing(project: string, signal: AbortSignal): Promise<GcpBilling> {
    try {
      await this.identity({ project, region: SUGGESTED_GCP_REGION });
      while (!signal.aborted) {
        const billing = (await this.options.cloud?.content())?.billing;
        const value = isRecord(billing) && Object.hasOwn(billing, project) ? billing[project] : "active";
        if (value !== "wait") return value === "missing" || value === "unchecked" ? value : "active";
        await sleep(250, signal);
      }
    } catch {}
    return "unchecked";
  }

  private async signedIn(): Promise<Exclude<GcloudState, "missing" | "logged-out">> {
    const state = await this.state();
    if (state === "missing") throw googleErrors.missing(this.options.binary ?? "gcloud");
    if (state === "logged-out") throw googleErrors.loginRequired();
    return state;
  }

  private async state(): Promise<GcloudState> {
    const { state = "ready", stateFile } = this.options;
    const written = stateFile ? (await Bun.file(stateFile).text().catch(() => "")).trim() : "";
    return written ? gcloudStateOf(written) : state;
  }

  private accountIn(state: GcloudState): string {
    return state === "other-account" ? "other@example.com" : "simulated@example.com";
  }

  private async projectsIn(state: GcloudState): Promise<GcpProject[]> {
    if (state === "no-access") return [];
    const fixed = SIMULATED_PROJECTS.map((p) => ({ ...p }));
    const added = (await this.projectsWithBilling()).filter((id) => !fixed.some((p) => p.id === id));
    return [...fixed, ...added.map((id) => ({ id, name: id }))];
  }

  /** A broken cloud file only hides the added projects. `billing` is the one that reports it, as `unchecked`. */
  private async projectsWithBilling(): Promise<string[]> {
    const content = await this.options.cloud?.content().catch(() => null);
    return isRecord(content?.billing) ? Object.keys(content.billing) : [];
  }
}

export const simulatedGoogleSecrets = (failing: readonly CloudProvider[]): GoogleSecretValues => new SimulatedSecrets(failing.includes("gcp") ? "gcp" : null);

export const simulatedSqlPasswords = (store: SimulatedSqlStore, failing: readonly CloudProvider[], failure: SqlPasswordFailure | null): CloudSqlPasswords =>
  new SimulatedCloudSqlPasswords(store, { keysFail: failing.includes("gcp"), failure });
