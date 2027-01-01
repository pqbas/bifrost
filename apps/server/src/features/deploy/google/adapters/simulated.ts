import type { CloudProvider, GcpIdentity, GcpProject, GcpProjectsResponse, GcpTarget } from "@bifrost/shared";
import { SimulatedSecrets } from "../../adapters/simulated-secrets.js";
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
}

export class SimulatedGoogle implements GoogleAccounts {
  constructor(private readonly options: SimulatedGoogleOptions = {}) {}

  async projects(): Promise<GcpProjectsResponse> {
    const state = await this.signedIn();
    if (state === "check-failed") throw googleErrors.checkFailed("simulated failure");
    return { account: this.accountIn(state), projects: this.projectsIn(state) };
  }

  async identity(target: GcpTarget | null): Promise<GcpIdentity> {
    const state = await this.signedIn();
    if (!target) throw googleErrors.targetMissing();
    if (state === "check-failed") throw googleErrors.checkFailed("simulated failure");
    const account = this.accountIn(state);
    if (!this.projectsIn(state).some((p) => p.id === target.project)) throw googleErrors.projectInaccessible(account, target.project);
    return { account, project: target.project, region: target.region };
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

  private projectsIn(state: GcloudState): GcpProject[] {
    return state === "no-access" ? [] : SIMULATED_PROJECTS.map((p) => ({ ...p }));
  }
}

export const simulatedGoogleSecrets = (failing: readonly CloudProvider[]): GoogleSecretValues => new SimulatedSecrets(failing.includes("gcp") ? "gcp" : null);

export const simulatedSqlPasswords = (store: SimulatedSqlStore, failing: readonly CloudProvider[], failure: SqlPasswordFailure | null): CloudSqlPasswords =>
  new SimulatedCloudSqlPasswords(store, { keysFail: failing.includes("gcp"), failure });
