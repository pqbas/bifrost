import { KEY_TYPES, type EnvVar, type KeyAttribute } from "./common.js";
import type { PropertyErrors } from "./kind.js";

export type Rec = Record<string, unknown>;
export const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === "string";
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isBool = (v: unknown): v is boolean => typeof v === "boolean";
export const oneOf =
  <T extends string>(values: readonly T[]) =>
  (v: unknown): v is T =>
    isStr(v) && (values as readonly string[]).includes(v);
const isKey = (v: unknown): v is KeyAttribute => isRec(v) && isStr(v.name) && oneOf(KEY_TYPES)(v.type);
export const isEnv = (v: unknown): v is EnvVar[] => Array.isArray(v) && v.every((e) => isRec(e) && isStr(e.key) && isStr(e.value));

export class ShapeError extends Error {}

export function pick<T>(input: Rec, field: string, guard: (v: unknown) => v is T, what: string): T | undefined {
  const value = input[field];
  if (value === undefined) return undefined;
  if (!guard(value)) throw new ShapeError(`${field} must be ${what}`);
  return value;
}

export const text = (i: Rec, field: string): string | undefined => pick(i, field, isStr, "a string");
export const number = (i: Rec, field: string): number | undefined => pick(i, field, isNum, "a number");
export const flag = (i: Rec, field: string): boolean | undefined => pick(i, field, isBool, "a boolean");
export const keyAttribute = (i: Rec, field: string): KeyAttribute | undefined => {
  const k = pick(i, field, isKey, "a {name, type} key");
  return k && { name: k.name, type: k.type };
};
export const choice = <T extends string>(i: Rec, field: string, values: readonly T[]): T | undefined =>
  pick(i, field, oneOf(values), `one of ${values.join(", ")}`);

export function defined<T extends object>(o: T): T {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
}

type Loose<T> = { [K in keyof T]: T[K] | undefined };
export const compact = <T extends object>(o: Loose<T>): T => defined(o) as T;

export function overridesOf<P extends { kind: string }>(p: P | undefined): Partial<Omit<P, "kind">> {
  if (!p) return {};
  const { kind: _kind, ...rest } = p;
  return defined(rest) as Partial<Omit<P, "kind">>;
}

export function checkInt(errors: PropertyErrors, field: string, value: number | undefined, [min, max]: readonly [number, number]): void {
  if (value === undefined) return;
  if (!Number.isInteger(value)) errors[field] = "Must be a whole number.";
  else if (value < min || value > max) errors[field] = `Must be between ${min} and ${max}.`;
}

export function checkName(errors: PropertyErrors, field: string, value: string | undefined, rule: (v: string) => string | null): void {
  if (value === undefined) return;
  const problem = value.trim() === "" ? "Can't be empty." : rule(value);
  if (problem) errors[field] = problem;
}

export const pattern = (re: RegExp, message: string) => (v: string): string | null => (re.test(v) ? null : message);

export const lowerHyphenName = (max: number) => (v: string): string | null => {
  if (!new RegExp(`^[a-z][a-z0-9-]{0,${max - 1}}$`).test(v)) return `Up to ${max} characters. Start with a lowercase letter and use lowercase letters, numbers or hyphens.`;
  return v.includes("--") || v.endsWith("-") ? "No double hyphens or trailing hyphen." : null;
};

const ENV_KEY = /^[A-Za-z][A-Za-z0-9_]*$/;

export function checkEnvironment(errors: PropertyErrors, environment: readonly EnvVar[] | undefined, reservedReason: (key: string) => string | null): void {
  const seen = new Set<string>();
  (environment ?? []).forEach(({ key }, i) => {
    const field = `environment.${i}.key`;
    const reserved = reservedReason(key);
    if (!key) errors[field] = "Name is required.";
    else if (!ENV_KEY.test(key)) errors[field] = "Start with a letter and use letters, numbers or underscores.";
    else if (reserved) errors[field] = reserved;
    else if (seen.has(key)) errors[field] = "Duplicate name.";
    seen.add(key);
  });
}

export const environment = (i: Rec): EnvVar[] | undefined => pick(i, "environment", isEnv, "a list of {key, value}")?.map(({ key, value }) => ({ key, value }));
