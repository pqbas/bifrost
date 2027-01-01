import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { defaultSimulatedName, type SimulatedIdentity } from "#server/features/deploy/adapters/simulated-cloud.js";
import { SIMULATED_STATE_FILE } from "#server/features/deploy/adapters/simulated-terraform.js";
import { DEPLOY_DIR } from "#server/features/deploy/adapters/workspace.js";
import { isRecord, records, text } from "../domain/json.js";
import type { StateResource } from "../domain/model.js";
import type { RecordedState, TrackedState } from "../domain/ports.js";

export const simulatedId = ({ type, name }: SimulatedIdentity): string => `${type}/${name}`;

export class SimulatedTrackedState implements TrackedState, RecordedState {
  async read(folder: string): Promise<StateResource[]> {
    return (await this.recorded(folder)) ?? [];
  }

  async recorded(folder: string): Promise<StateResource[] | null> {
    const file = join(folder, DEPLOY_DIR, SIMULATED_STATE_FILE);
    if (!(await Bun.file(file).exists())) return null;
    const state: unknown = JSON.parse(await readFile(file, "utf8"));
    if (!isRecord(state) || !Array.isArray(state.resources)) throw new Error("the simulated state is not valid");
    return records(state.resources).map((r) => {
      const address = text(r.address);
      const type = text(r.type);
      return { address, type, ids: [simulatedId({ type, name: text(r.name) || defaultSimulatedName(address) })] };
    });
  }
}
