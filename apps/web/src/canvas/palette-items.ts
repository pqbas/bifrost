import { BLOCKS, CLOUD_IDS, CLOUD_PROVIDERS, cloudOfKind, type BlockKind, type CloudProvider } from "@bifrost/shared";
import type { ZoneItem } from "../diagram/flow-types";

export interface ZoneSpec {
  label: string;
  title: string;
  provider?: CloudProvider;
}

export const ZONES: Readonly<Record<ZoneItem, ZoneSpec>> = {
  zone: { label: "Zone", title: "Zone" },
  "zone-aws": { label: "AWS zone", title: "AWS", provider: "aws" },
  "zone-gcp": { label: "GCP zone", title: "GCP", provider: "gcp" },
};
export const ZONE_ITEMS = Object.keys(ZONES) as ZoneItem[];

export const isZoneItem = (item: string): item is ZoneItem => item in ZONES;

export const cloudName = (kind: BlockKind): string => {
  const cloud = cloudOfKind(kind);
  return cloud ? CLOUD_PROVIDERS[cloud].label : "Any cloud";
};

const cloudWords = (cloud: CloudProvider | null | undefined): string[] => (cloud ? [cloud, CLOUD_PROVIDERS[cloud].label] : []);

export function blockWords(kind: BlockKind): string[] {
  const { label, tech, description } = BLOCKS[kind];
  return [label, tech, kind, description, ...cloudWords(cloudOfKind(kind))];
}

export const zoneWords = (item: ZoneItem): string[] => [ZONES[item].label, "zone account vpc stage", ...cloudWords(ZONES[item].provider)];

/** `query` in lowercase. An empty one matches everything. */
export const matchesQuery = (words: readonly string[], query: string): boolean => words.some((w) => w.toLowerCase().includes(query));

/** Kinds of a category split by cloud, in the order of the clouds, with the ones of no cloud last. */
export function byCloud(kinds: readonly BlockKind[]): Array<{ cloud: string; kinds: BlockKind[] }> {
  return [...CLOUD_IDS, null].flatMap((cloud) => {
    const [first, ...rest] = kinds.filter((k) => cloudOfKind(k) === cloud);
    return first ? [{ cloud: cloudName(first), kinds: [first, ...rest] }] : [];
  });
}
