import { BLOCKS, type BlockKind } from "./blocks.js";

export const MAX_NAME_LENGTH = 40;
export const DEFAULT_PROJECT = "bifrost";

export function toIdentifier(text: string, fallback: string): string {
  const base = text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, MAX_NAME_LENGTH)
    .replace(/_+$/, "");
  if (!base) return fallback;
  return /^[a-z]/.test(base) ? base : `${fallback}_${base}`;
}

export const snakeCase = (camel: string): string => camel.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
export const kebab = (identifier: string): string => identifier.replace(/_/g, "-");
export const pascal = (identifier: string): string =>
  identifier
    .split("_")
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join("");

export function projectSlug(projectName: string): string {
  const slug = kebab(toIdentifier(projectName, DEFAULT_PROJECT));
  return slug === "untitled" ? DEFAULT_PROJECT : slug;
}

export interface NamedBlock {
  kind: BlockKind;
  name?: string | undefined;
}

export const blockLabel = (block: NamedBlock): string => block.name?.trim() || BLOCKS[block.kind].label;

export function uniqueBlockIdentifiers(blocks: readonly NamedBlock[]): string[] {
  const taken = new Set<string>();
  return blocks.map((block) => {
    const base = toIdentifier(blockLabel(block), snakeCase(block.kind));
    let id = base;
    for (let i = 2; taken.has(id); i++) id = `${base}_${i}`;
    taken.add(id);
    return id;
  });
}

export const BLOCK_NAME_MAX = 60;

const CONTROL_SEPARATOR_AND_BIDI_CHARS = /[\p{Cc}\p{Zl}\p{Zp}\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/u;
const FORBIDDEN_NAME_CHARS_ALL = new RegExp(CONTROL_SEPARATOR_AND_BIDI_CHARS.source, "gu");

export const hasForbiddenNameChars = (text: string): boolean => CONTROL_SEPARATOR_AND_BIDI_CHARS.test(text);

export function nameTextError(text: string, max: number): string | null {
  if (hasForbiddenNameChars(text)) return "El nombre no puede tener saltos de línea, tabulaciones ni caracteres de control.";
  if (text.trim().length > max) return `El nombre admite hasta ${max} caracteres.`;
  return null;
}

export const blockNameError = (name: string): string | null => nameTextError(name, BLOCK_NAME_MAX);

export function sanitizeNameText(text: string, max = Number.POSITIVE_INFINITY): string {
  return text.replace(FORBIDDEN_NAME_CHARS_ALL, " ").replace(/\s+/g, " ").trim().slice(0, max).trim();
}
