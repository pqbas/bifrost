/** A version id is `<semver>-<build>`, the build being a sortable UTC stamp (`20261224T153000`) or `dev`. */
export interface ParsedVersion {
  parts: number[];
  build: string;
}

export function parseVersionId(id: string): ParsedVersion | null {
  const match = /^(\d+)\.(\d+)\.(\d+)-([A-Za-z0-9.]+)$/.exec(id);
  if (!match) return null;
  return { parts: [Number(match[1]), Number(match[2]), Number(match[3])], build: match[4] ?? "" };
}

/** Negative when `a` is older than `b`. Unparseable ids sort first, so cleanup removes them before real versions. */
export function compareVersionIds(a: string, b: string): number {
  const pa = parseVersionId(a);
  const pb = parseVersionId(b);
  if (!pa || !pb) return (pa ? 1 : 0) - (pb ? 1 : 0) || a.localeCompare(b);
  for (let i = 0; i < 3; i++) {
    const d = (pa.parts[i] ?? 0) - (pb.parts[i] ?? 0);
    if (d) return d;
  }
  if (pa.build === pb.build) return 0;
  if (pa.build === "dev") return -1;
  if (pb.build === "dev") return 1;
  return pa.build < pb.build ? -1 : 1;
}
