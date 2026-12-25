import { serverBlock } from "../../../blocks/registry.js";
import type { Topology } from "../../terraform/domain/model.js";
import type { Place, TriggerFact } from "./context.js";

export const SAMPLE_TIME = "2026-01-15T12:00:00Z";
export const SAMPLE_EPOCH_MS = "1768478400000";

export const sampleMessage = (): Record<string, unknown> => ({ id: "msg-0001", type: "ejemplo.creado", data: { clave: "valor" } });

export function sampleEvent(t: Topology, trigger: TriggerFact | undefined, place: Place): unknown {
  if (!trigger) return sampleMessage();
  return serverBlock(trigger.from.kind).handoff.sampleEvent?.(t, trigger, place) ?? sampleMessage();
}

export const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;
