import type { ChangeAction, LogLevel, DeployedOutput, DeployedResource, PlanSummary, PlannedResource, RunDiagnostic } from "@bifrost/shared";
import { outputOwner, ownerOf, type AddressIndex } from "./addresses.js";

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown): string => (typeof v === "string" ? v : "");

export function actionOf(actions: unknown): ChangeAction | null {
  if (!Array.isArray(actions)) return null;
  const key = [...actions].map(String).sort().join(",");
  if (key === "create") return "create";
  if (key === "update") return "update";
  if (key === "delete") return "delete";
  if (key === "create,delete") return "replace";
  return null;
}

function plannedAction(change: unknown): ChangeAction | null {
  if (!isRecord(change)) return null;
  const action = actionOf(change.actions);
  if (!isRecord(change.importing)) return action;
  const keeps = action === "update" || (Array.isArray(change.actions) && change.actions.join() === "no-op");
  return keeps ? "adopt" : action;
}

export function countedPlan(resources: PlannedResource[]): PlanSummary {
  const count = (...actions: ChangeAction[]) => resources.filter((r) => actions.includes(r.action)).length;
  const adopt = count("adopt");
  return { add: count("create", "replace"), change: count("update"), destroy: count("delete", "replace"), ...(adopt ? { adopt } : {}), resources };
}

export function summarizePlan(planJson: unknown, index: AddressIndex): PlanSummary {
  const changes = isRecord(planJson) && Array.isArray(planJson.resource_changes) ? planJson.resource_changes : [];
  const resources: PlannedResource[] = [];
  for (const rc of changes) {
    if (!isRecord(rc) || rc.mode === "data") continue;
    const action = plannedAction(rc.change);
    if (!action) continue;
    const address = text(rc.address);
    resources.push({ address, type: text(rc.type), action, ...ownerOf(index, address), status: null });
  }
  return countedPlan(resources);
}

function moduleResources(module: unknown): Record<string, unknown>[] {
  if (!isRecord(module)) return [];
  const own = Array.isArray(module.resources) ? module.resources.filter(isRecord) : [];
  const children = Array.isArray(module.child_modules) ? module.child_modules.flatMap(moduleResources) : [];
  return [...own, ...children];
}

const OUTPUT_VALUE_MAX = 2000;

function outputText(value: unknown): string {
  const s = typeof value === "string" ? value : JSON.stringify(value) ?? "";
  return s.length > OUTPUT_VALUE_MAX ? `${s.slice(0, OUTPUT_VALUE_MAX)}…` : s;
}

export function summarizeState(stateJson: unknown, index: AddressIndex): { resources: DeployedResource[]; outputs: DeployedOutput[] } {
  const values = isRecord(stateJson) && isRecord(stateJson.values) ? stateJson.values : {};
  const resources = moduleResources(values.root_module)
    .filter((r) => r.mode !== "data")
    .map((r) => ({ address: text(r.address), type: text(r.type), ...ownerOf(index, text(r.address)) }));
  const rawOutputs = isRecord(values.outputs) ? values.outputs : {};
  const outputs = Object.entries(rawOutputs).map(([name, o]) => {
    const sensitive = isRecord(o) && o.sensitive === true;
    return { name, sensitive, value: sensitive ? "" : outputText(isRecord(o) ? o.value : null), nodeIds: outputOwner(index, name) };
  });
  return { resources, outputs };
}

export type UiEvent =
  | { kind: "start" | "complete" | "errored"; address: string }
  | { kind: "diagnostic"; diagnostic: RunDiagnostic }
  | { kind: "none" };

export interface UiLine {
  message: string;
  level: LogLevel;
  raw: string | null;
  event: UiEvent;
}

const HOOK_EVENTS: Record<string, "start" | "complete" | "errored"> = {
  apply_start: "start",
  apply_complete: "complete",
  apply_errored: "errored",
};

export function plainLevel(line: string): LogLevel {
  if (/^(│\s*)?Error\b/.test(line)) return "error";
  if (/^(│\s*)?Warning\b/.test(line)) return "warn";
  if (/^Success!|successfully initialized|Apply complete!/.test(line)) return "ok";
  return "info";
}

function jsonLevel(parsed: Record<string, unknown>, type: string): LogLevel {
  if (parsed["@level"] === "error" || type === "apply_errored") return "error";
  if (parsed["@level"] === "warn") return "warn";
  if (type === "apply_complete") return "ok";
  if (type === "change_summary") return "note";
  return "info";
}

export function parseUiLine(line: string): UiLine {
  let parsed: unknown;
  try {
    parsed = line.startsWith("{") ? JSON.parse(line) : null;
  } catch {
    parsed = null;
  }
  if (!isRecord(parsed)) return { message: line, level: plainLevel(line), raw: null, event: { kind: "none" } };
  const message = text(parsed["@message"]);
  const type = text(parsed.type);
  const level = jsonLevel(parsed, type);
  const hookKind = HOOK_EVENTS[type];
  if (hookKind) {
    const resource = isRecord(parsed.hook) && isRecord(parsed.hook.resource) ? parsed.hook.resource : {};
    return { message, level, raw: line, event: { kind: hookKind, address: text(resource.addr) } };
  }
  if (type === "diagnostic" && isRecord(parsed.diagnostic)) {
    const d = parsed.diagnostic;
    const detail = text(d.detail);
    const diagnostic: RunDiagnostic = {
      severity: d.severity === "warning" ? "warning" : "error",
      summary: text(d.summary),
      detail,
      address: text(d.address) || null,
    };
    const shown = [message || `${diagnostic.severity === "error" ? "Error" : "Warning"}: ${diagnostic.summary}`, detail].filter(Boolean).join("\n");
    return { message: shown, level: diagnostic.severity === "error" ? "error" : "warn", raw: line, event: { kind: "diagnostic", diagnostic } };
  }
  return { message, level, raw: line, event: { kind: "none" } };
}
