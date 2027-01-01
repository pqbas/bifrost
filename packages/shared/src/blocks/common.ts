export const KEY_TYPES = ["S", "N", "B"] as const;
export type KeyType = (typeof KEY_TYPES)[number];

export type RuntimeFamily = "node" | "python";

export interface EnvVar {
  key: string;
  value: string;
}

export interface KeyAttribute {
  name: string;
  type: KeyType;
}

export const PORT_LIMITS = [1, 65535] as const;
