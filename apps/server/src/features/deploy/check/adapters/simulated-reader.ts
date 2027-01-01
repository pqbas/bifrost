import { cloudOfResourceType, type CloudCheckCode, type CloudProvider, type GcpTarget, type TerraformFile } from "@bifrost/shared";
import { belongsTo, fixedSimulatedName, simulatedNameParts, type SimulatedAccess, type SimulatedCloud } from "#server/features/deploy/adapters/simulated-cloud.js";
import { googleCheckFailure } from "#server/features/deploy/google/domain/check-failure.js";
import type { GoogleAccounts } from "#server/features/deploy/google/domain/ports.js";
import { CloudCheckFailure } from "../domain/failures.js";
import type { CloudFindings, ExpectedResource } from "../domain/model.js";
import type { CheckInput, CloudReader } from "../domain/ports.js";
import { scanResources } from "../domain/scan.js";
import { simulatedId } from "./simulated-state.js";

const CODE_OF_ACCESS: Readonly<Record<Exclude<SimulatedAccess, "ready" | "wait">, CloudCheckCode>> = {
  missing: "tool_missing",
  "logged-out": "login_required",
  expired: "login_required",
  "other-account": "wrong_account",
  denied: "access_denied",
  "no-answer": "no_answer",
  failed: "check_failed",
};

const aborted = (signal: AbortSignal): Promise<never> =>
  new Promise((_, reject) => {
    const stop = (): void => reject(signal.reason);
    if (signal.aborted) stop();
    else signal.addEventListener("abort", stop, { once: true });
  });

export class SimulatedReader<C extends CloudProvider> implements CloudReader<C> {
  constructor(
    private readonly cloud: C,
    private readonly simulated: SimulatedCloud,
    private readonly binary: string,
    private readonly signIn: (place: CheckInput<C>["place"]) => Promise<void> = async () => undefined,
  ) {}

  async check({ projectId, place, tracked }: CheckInput<C>, signal: AbortSignal): Promise<CloudFindings> {
    const access = await this.simulated.access(this.cloud);
    if (access === "wait") return aborted(signal);
    if (access !== "ready") throw new CloudCheckFailure(CODE_OF_ACCESS[access], { binary: this.binary, reason: "simulated failure" });
    await this.signIn(place);

    const existing = await this.simulated.resources(projectId);
    if (!existing) return { missing: [], differs: [], orphans: [] };
    const byId = new Map(existing.map((r) => [simulatedId(r), r]));
    const trackedIds = new Set(tracked.flatMap((r) => r.ids));
    const found = tracked.map(({ address, ids }) => ({ address, resource: ids.map((id) => byId.get(id)).find((r) => r !== undefined) }));
    return {
      missing: found.filter((r) => !r.resource).map((r) => r.address),
      differs: found.filter((r) => r.resource?.changed).map((r) => r.address),
      orphans: existing
        .filter((r) => cloudOfResourceType(r.type) === this.cloud && belongsTo(projectId, r) && !trackedIds.has(simulatedId(r)))
        .map(({ type, name }) => ({ type, name, id: simulatedId({ type, name }) })),
    };
  }

  expected(files: readonly TerraformFile[]): ExpectedResource[] {
    return scanResources(files)
      .filter((r) => cloudOfResourceType(r.type) === this.cloud)
      .map((r) => {
        const fixedName = fixedSimulatedName(r);
        return { address: r.address, ...(fixedName === null ? simulatedNameParts(r.address) : { type: r.type, name: fixedName, prefix: false }) };
      });
  }
}

export const simulatedReaders = (simulated: SimulatedCloud, google: GoogleAccounts, bins: { aws: string; gcloud: string }) => ({
  aws: new SimulatedReader("aws", simulated, bins.aws),
  gcp: new SimulatedReader("gcp", simulated, bins.gcloud, async (place: GcpTarget) => {
    try {
      await google.identity(place);
    } catch (err) {
      throw googleCheckFailure(err, bins.gcloud);
    }
  }),
});
