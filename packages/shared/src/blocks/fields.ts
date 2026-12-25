import { KEY_TYPES, type EnvVar, type KeyAttribute } from "./common.js";
import type { PropertyErrors, PropertyField } from "./kind.js";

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
  if (!Number.isInteger(value)) errors[field] = "Debe ser un número entero.";
  else if (value < min || value > max) errors[field] = `Debe estar entre ${min} y ${max}.`;
}

export function checkName(errors: PropertyErrors, field: string, value: string | undefined, rule: (v: string) => string | null): void {
  if (value === undefined) return;
  const problem = value.trim() === "" ? "No puede estar vacío." : rule(value);
  if (problem) errors[field] = problem;
}

export const pattern = (re: RegExp, message: string) => (v: string): string | null => (re.test(v) ? null : message);

export const lowerHyphenName = (max: number) => (v: string): string | null => {
  if (!new RegExp(`^[a-z][a-z0-9-]{0,${max - 1}}$`).test(v)) return `Hasta ${max} caracteres, empieza con letra minúscula y usa minúsculas, números o guiones.`;
  return v.includes("--") || v.endsWith("-") ? "Sin guiones dobles ni guion al final." : null;
};

export const derivedName = (what: string): PropertyField => ({ type: "string", hint: `Nombre físico de ${what} en AWS. Si falta, se deriva del proyecto y del nombre del bloque.` });

