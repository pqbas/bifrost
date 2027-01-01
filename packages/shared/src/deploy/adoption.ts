import type { CloudProvider } from "../providers.js";
import { AWS_ADOPTABLE_TYPES, AWS_UNADOPTABLE_TYPES } from "./aws/adoption.js";
import { GOOGLE_ADOPTABLE_TYPES } from "./google/adoption.js";

export const ADOPTABLE_TYPES = { ...GOOGLE_ADOPTABLE_TYPES, ...AWS_ADOPTABLE_TYPES } as const;
export type AdoptableType = keyof typeof ADOPTABLE_TYPES;

export const isAdoptableType = (type: string): type is AdoptableType => Object.hasOwn(ADOPTABLE_TYPES, type);

export type AdoptionStatus = "checking" | "waiting" | "adopting" | "adopted" | "rejected" | "failed" | "cancelled" | "discarded";
export type AdoptionOutcome = "pending" | "adopted" | "not_adopted";
export type AdoptionReason = "unsupported_type" | "already_tracked" | "not_found" | "unreadable" | "other_tool" | "other_project" | "not_proven" | "unsafe_plan";

export interface AdoptedResource {
  address: string;
  type: string;
  cloud: CloudProvider;
  name: string | null;
  nodeIds: string[];
  outcome: AdoptionOutcome;
  reason: AdoptionReason | null;
}

export interface RunAdoption {
  status: AdoptionStatus;
  message: string;
  resources: AdoptedResource[];
}

const TYPE_LABELS: Readonly<Record<string, string>> = { ...ADOPTABLE_TYPES, ...AWS_UNADOPTABLE_TYPES };

export const adoptedResourceText = ({ address, type, name }: Pick<AdoptedResource, "address" | "type" | "name">): string =>
  name === null ? address : `${TYPE_LABELS[type] ?? type} "${name}"`;
