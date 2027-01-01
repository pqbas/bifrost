import type { CloudProvider } from "@bifrost/shared";
import { untilAborted } from "#server/shared/abort.js";
import { sameResource, type SimulatedCloud } from "#server/features/deploy/adapters/simulated-cloud.js";
import { simulatedId } from "#server/features/deploy/check/adapters/simulated-state.js";
import { CloudCheckFailure } from "#server/features/deploy/check/domain/failures.js";
import type { JsonRecord } from "#server/features/deploy/check/domain/json.js";
import type { NamedResource, OwnershipQuery, OwnershipReader, OwnershipReaders } from "../domain/ports.js";

const neverAnswers = (): Promise<never> => new Promise(() => undefined);

export class SimulatedOwnership<C extends CloudProvider> implements OwnershipReader<C> {
  constructor(private readonly simulated: SimulatedCloud) {}

  async readTags({ projectId, address, type, name }: OwnershipQuery<C>, signal: AbortSignal): Promise<JsonRecord | null> {
    switch (await this.simulated.tagsReading(address)) {
      case "failed":
        throw new CloudCheckFailure("check_failed", { reason: "simulated failure" });
      case "missing":
        return null;
      case "wait":
        return untilAborted(neverAnswers(), signal);
      case null: {
        const existing = await this.simulated.resources(projectId);
        return existing?.find((r) => sameResource(r, { type, name }))?.tags ?? null;
      }
    }
  }

  stateId(resource: NamedResource): string {
    return simulatedId(resource);
  }
}

export const simulatedOwnership = (simulated: SimulatedCloud): OwnershipReaders => ({
  aws: new SimulatedOwnership(simulated),
  gcp: new SimulatedOwnership(simulated),
});
