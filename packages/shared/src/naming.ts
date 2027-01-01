import { BLOCKS, type BlockKind } from "./blocks.js";
import { completeDefinition } from "./blocks/registry.js";
import type { DerivedNameLimits } from "./blocks/kind.js";
import type { BlockProperties } from "./properties.js";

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

const HASH_LENGTH = 7;

/** Short stable hash that works the same in the browser and the server. It only tells names apart, it protects nothing. */
export function shortHash(text: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36).padStart(HASH_LENGTH, "0").slice(-HASH_LENGTH);
}

/** Trims `name` to `max` with a hash of the full name at the end, so trimmed names stay different. */
export function hashedName(name: string, max: number, hashOf = name): string {
  const head = name.slice(0, max - HASH_LENGTH - 1).replace(/-+$/, "");
  return `${head}-${shortHash(hashOf)}`;
}

export function fitName(full: string, { min = 1, max, adapt }: DerivedNameLimits): string {
  const adapted = adapt?.(full) ?? full;
  return adapted === full && full.length >= min && full.length <= max ? full : hashedName(adapted, max, full);
}

export const fittedDerivedName = (slug: string, identifier: string, limits: DerivedNameLimits): string => fitName(`${slug}-${kebab(identifier)}`, limits);

export interface NamedBlock {
  kind: BlockKind;
  name?: string | undefined;
  properties?: BlockProperties | undefined;
}

export function defaultBlockLabel(block: Pick<NamedBlock, "kind" | "properties">): string {
  const own = block.properties?.kind === block.kind ? block.properties : undefined;
  return completeDefinition(block.kind).displayLabel?.(own) ?? BLOCKS[block.kind].label;
}

export const blockLabel = (block: NamedBlock): string => block.name?.trim() || defaultBlockLabel(block);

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
  if (hasForbiddenNameChars(text)) return "The name can't contain line breaks, tabs or control characters.";
  if (text.trim().length > max) return `The name can have up to ${max} characters.`;
  return null;
}

export const blockNameError = (name: string): string | null => nameTextError(name, BLOCK_NAME_MAX);

export function sanitizeNameText(text: string, max = Number.POSITIVE_INFINITY): string {
  return text.replace(FORBIDDEN_NAME_CHARS_ALL, " ").replace(/\s+/g, " ").trim().slice(0, max).trim();
}
