import { rename, stat } from "node:fs/promises";
import { parseDiagram, type Diagram } from "@bifrost/shared";
import { InvalidState } from "#server/shared/errors.js";
import type { LegacyDiagramSource } from "./domain.js";

export class LegacyDiagramFile implements LegacyDiagramSource {
  constructor(private readonly file: string) {}

  async read(): Promise<Diagram | null> {
    const f = Bun.file(this.file);
    if (!(await f.exists())) return null;
    const parsed = parseDiagram(await f.json().catch(() => null));
    if (!parsed.ok) throw new InvalidState(`legacy diagram ${this.file} is invalid: ${parsed.error}`);
    return parsed.diagram;
  }

  async archive(): Promise<void> {
    for (let n = 1; ; n++) {
      const target = n === 1 ? `${this.file}.migrated` : `${this.file}.migrated-${n}`;
      if (await stat(target).catch(() => null)) continue;
      await rename(this.file, target);
      return;
    }
  }
}
