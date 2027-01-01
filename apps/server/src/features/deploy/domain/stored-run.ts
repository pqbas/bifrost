import type { ChangeAction, DeployKind } from "@bifrost/shared";
import { isRecord } from "../check/domain/json.js";
import type { StoredRun } from "./ports.js";

const KINDS: Readonly<Record<DeployKind, true>> = { deploy: true, destroy: true };
const ACTIONS: Readonly<Record<ChangeAction, true>> = { create: true, update: true, delete: true, replace: true, adopt: true };

const isOneOf = (known: object, value: unknown): boolean => typeof value === "string" && Object.hasOwn(known, value);
const isAbsentOrList = (value: unknown): boolean => value === undefined || value === null || Array.isArray(value);

const isPlannedResource = (v: unknown): boolean =>
  isRecord(v) && typeof v.address === "string" && typeof v.type === "string" && isOneOf(ACTIONS, v.action) && isAbsentOrList(v.nodeIds) && isAbsentOrList(v.edgeIds);
const isStep = (v: unknown): boolean => isRecord(v) && typeof v.id === "string" && typeof v.status === "string";
const isPlan = (v: unknown): boolean => v === undefined || v === null || (isRecord(v) && Array.isArray(v.resources) && v.resources.every(isPlannedResource));

export const isStoredRun = (raw: unknown, id: string): raw is StoredRun =>
  isRecord(raw) && raw.id === id && isOneOf(KINDS, raw.kind) && typeof raw.status === "string" && isPlan(raw.plan) && (!Array.isArray(raw.steps) || raw.steps.every(isStep));
