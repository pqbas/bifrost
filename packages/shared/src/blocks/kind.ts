import type { CloudProvider } from "../providers.js";

export const BLOCK_CATEGORIES = {
  entry: "Entrada",
  compute: "Cómputo",
  data: "Datos",
  messaging: "Integración",
  ai: "IA",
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

export type ConnectionKind =
  | "apiRoute"
  | "apiToAlb"
  | "albTarget"
  | "access"
  | "consumeQueue"
  | "snsSubscription"
  | "eventTarget"
  | "s3Notification"
  | "sfnInvoke";

export interface BlockWiring<P> {
  readonly targets?: Readonly<Record<string, ConnectionKind>>;
  readonly compute?: boolean;
  readonly accessTarget?: boolean;
  readonly receiveReason?: string;
  readonly sendReason?: string;
  readonly rejectIncoming?: (kind: ConnectionKind, properties: P | undefined) => string | null;
}

export interface BlockDefinition<P extends { kind: string }, S> {
  readonly kind: P["kind"];
  readonly provider: CloudProvider;
  readonly spec: BlockSpec;
  readonly fields: FieldsOf<P>;
  readonly parse: (input: Record<string, unknown>) => P;
  readonly validate: (p: P, errors: PropertyErrors) => void;
  readonly settings: (p?: P) => S;
  readonly defaults?: object;
  readonly nameField?: Exclude<keyof P, "kind">;
  readonly physicalSuffix?: (p: P) => string;
  readonly handoff: HandoffMode | null;
  readonly wiring: BlockWiring<P>;
}

export const defineBlock =
  <P extends { kind: string }, S>() =>
  <const D extends BlockDefinition<P, S>>(definition: D): D =>
    definition;

export type PropertiesOfDefinition<D> = D extends BlockDefinition<infer P, unknown> ? P : never;
export type SettingsOfDefinition<D> = D extends { settings: (p?: never) => infer S } ? S : never;
