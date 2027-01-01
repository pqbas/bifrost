import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { DEPLOY_DIR, STATE_FILE } from "#server/features/deploy/adapters/workspace.js";
import { isRecord, records, text, type JsonRecord } from "../domain/json.js";
import type { StateResource } from "../domain/model.js";
import type { RecordedState, TrackedState } from "../domain/ports.js";

const ID_ATTRIBUTES = ["arn", "id", "name", "self_link"] as const;

function instanceKey({ index_key: key }: JsonRecord): string {
  if (typeof key === "number") return `[${key}]`;
  return typeof key === "string" ? `[${JSON.stringify(key)}]` : "";
}

function idsOf({ attributes }: JsonRecord): string[] {
  if (!isRecord(attributes)) return [];
  return [...new Set(ID_ATTRIBUTES.map((key) => text(attributes[key])).filter(Boolean))];
}

export const addressOf = (resource: JsonRecord): string => [text(resource.module), text(resource.type), text(resource.name)].filter(Boolean).join(".");
export const managedIn = (state: JsonRecord): JsonRecord[] => records(state.resources).filter((r) => r.mode === "managed");

export async function readTerraformState(folder: string): Promise<JsonRecord | null> {
  const file = join(folder, DEPLOY_DIR, STATE_FILE);
  if (!(await Bun.file(file).exists())) return null;
  const state: unknown = JSON.parse(await readFile(file, "utf8"));
  if (!isRecord(state) || !Array.isArray(state.resources)) throw new Error("the Terraform state is not valid");
  return state;
}

export class TerraformTrackedState implements TrackedState, RecordedState {
  async read(folder: string): Promise<StateResource[]> {
    return (await this.recorded(folder)) ?? [];
  }

  async recorded(folder: string): Promise<StateResource[] | null> {
    const state = await readTerraformState(folder);
    if (!state) return null;
    return managedIn(state).flatMap((resource) =>
      records(resource.instances).map((instance) => ({
        address: `${addressOf(resource)}${instanceKey(instance)}`,
        type: text(resource.type),
        ids: idsOf(instance),
      })),
    );
  }
}
