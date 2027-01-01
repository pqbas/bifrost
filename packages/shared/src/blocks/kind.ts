import type { CloudProvider } from "../providers.js";
import type { AwsConnectionKind } from "./aws/contract.js";
import type { GoogleConnectionKind } from "./google/contract.js";

export const BLOCK_CATEGORIES = {
  entry: "Entry",
  compute: "Compute",
  data: "Data",
  messaging: "Integration",
  ai: "AI",
  external: "External",
} as const;

export type BlockCategory = keyof typeof BLOCK_CATEGORIES;

export interface BlockSpec {
  readonly label: string;
  readonly tech: string;
  readonly terraformType: string;
  readonly description: string;
  readonly category: BlockCategory;
}

export type PropertyType = "string" | "integer" | "boolean" | "enum" | "keyAttribute" | "envVars";

export interface PropertyField {
  type: PropertyType;
  hint: string;
  values?: readonly string[];
  range?: readonly [number, number];
  default?: unknown;
}

export type FieldsOf<P> = { [F in Exclude<keyof P, "kind">]-?: PropertyField };

export type Settings<P extends { kind: string }, Optional extends keyof P> = Required<Omit<P, Optional | "kind">> & Pick<P, Optional>;

export type PropertyErrors = Record<string, string>;

export type HandoffMode = "code" | "config";

export type ConnectionKind = "access" | AwsConnectionKind | GoogleConnectionKind;

export interface BlockWiring<P, Kind extends ConnectionKind = ConnectionKind> {
  readonly targets: Readonly<Record<string, Kind>>;
  readonly rejectIncoming?: (kind: ConnectionKind, properties: P | undefined) => string | null;
}

export interface DerivedNameLimits {
  readonly min?: number;
  readonly max: number;
  /** Rewrites words the service refuses. A rewritten name also gets a hash, so it stays unique. */
  readonly adapt?: (name: string) => string;
}

export interface BlockDefinition<P extends { kind: string }, S> {
  readonly kind: P["kind"];
  /** Null for a block that belongs to no cloud. */
  readonly provider: CloudProvider | null;
  readonly spec: BlockSpec;
  readonly fields: FieldsOf<P>;
  readonly parse: (input: Record<string, unknown>) => P;
  readonly validate: (p: P, errors: PropertyErrors) => void;
  readonly settings: (p?: P) => S;
  readonly defaults?: object;
  readonly nameField?: Exclude<keyof P, "kind">;
  /** Limits of the derived name when the service has them; the name is then written in full, trimmed to fit. */
  readonly derivedName?: DerivedNameLimits;
  readonly physicalSuffix?: (p: P) => string;
  readonly displayLabel?: (p: P | undefined) => string;
  readonly handoff: HandoffMode | null;
  readonly wiring: BlockWiring<P>;
}

export const DEFINITION_DEFAULTS = {
  defaults: {},
  nameField: null,
  derivedName: null,
  physicalSuffix: () => "",
  displayLabel: null,
  wiring: {
    rejectIncoming: () => null,
  },
} as const;

export interface UnboundBlockDefinition<P extends { kind: string }, S> extends BlockDefinition<P, S> {
  readonly provider: null;
}

export const defineBlock =
  <P extends { kind: string }, S>() =>
  <const D extends UnboundBlockDefinition<P, S>>(definition: D): D =>
    definition;

export type PropertiesOfDefinition<D> = D extends BlockDefinition<infer P, unknown> ? P : never;
export type SettingsOfDefinition<D> = D extends { settings: (p?: never) => infer S } ? S : never;
