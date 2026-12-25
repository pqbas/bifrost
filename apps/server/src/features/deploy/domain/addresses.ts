import type { TerraformFile } from "@bifrost/shared";

export interface Owner {
  nodeIds: string[];
  edgeIds: string[];
}

export type AddressIndex = Record<string, Owner>;

const DECLARATION = /^(resource|data|module|output)\s+"([^"]+)"(?:\s+"([^"]+)")?/;
const NO_OWNER: Owner = { nodeIds: [], edgeIds: [] };

function keyOf(kind: string, first: string, second: string | undefined): string | null {
  if (kind === "resource" && second) return `${first}.${second}`;
  if (kind === "data" && second) return `data.${first}.${second}`;
  if (kind === "module") return `module.${first}`;
  if (kind === "output") return `output.${first}`;
  return null;
}

export function indexAddresses(files: TerraformFile[]): AddressIndex {
  const index: AddressIndex = {};
  for (const file of files) {
    const lines = file.content.split("\n");
    lines.forEach((text, i) => {
      const match = DECLARATION.exec(text);
      if (!match) return;
      const key = keyOf(match[1] ?? "", match[2] ?? "", match[3]);
      if (!key) return;
      const line = i + 1;
      const range = file.ranges.find((r) => r.start <= line && line <= r.end);
      index[key] = range ? { nodeIds: [...range.nodeIds], edgeIds: [...range.edgeIds] } : NO_OWNER;
    });
  }
  return index;
}

const MODULE_PREFIX = /^module\.([^.[]+)/;
const RESOURCE = /^(data\.)?([^.[]+)\.([^.[]+)/;

export function configKeyOf(address: string): string {
  const mod = MODULE_PREFIX.exec(address);
  if (mod) return `module.${mod[1]}`;
  const res = RESOURCE.exec(address);
  return res ? `${res[1] ?? ""}${res[2]}.${res[3]}` : address;
}

export function ownerOf(index: AddressIndex, address: string): Owner {
  const owner = index[configKeyOf(address)] ?? NO_OWNER;
  return { nodeIds: [...owner.nodeIds], edgeIds: [...owner.edgeIds] };
}

export function outputOwner(index: AddressIndex, name: string): string[] {
  return [...(index[`output.${name}`]?.nodeIds ?? [])];
}
