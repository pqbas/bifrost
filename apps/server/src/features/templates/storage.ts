import { readdir } from "node:fs/promises";
import { basename, join } from "node:path";
import { parseDiagram } from "@bifrost/shared";
import type { Template, TemplateCatalog } from "./domain.js";

const TEMPLATE_ID = /^[a-z0-9][a-z0-9-]*$/;

export class TemplateFolder implements TemplateCatalog {
  constructor(private readonly folder: string) {}

  async list(): Promise<Template[]> {
    const files = await readdir(this.folder).catch(() => [] as string[]);
    const ids = files.filter((f) => f.endsWith(".json")).map((f) => basename(f, ".json")).filter((id) => TEMPLATE_ID.test(id)).sort();
    const templates = await Promise.all(ids.map((id) => this.get(id)));
    return templates.filter((t): t is Template => t !== null);
  }

  async get(id: string): Promise<Template | null> {
    if (!TEMPLATE_ID.test(id)) return null;
    return readTemplate(id, join(this.folder, `${id}.json`));
  }
}

/** Templates embedded in the packaged binary: template id to the path of its JSON file (a `$bunfs` path there). */
export class TemplateFiles implements TemplateCatalog {
  constructor(private readonly files: Record<string, string>) {}

  async list(): Promise<Template[]> {
    const ids = Object.keys(this.files).filter((id) => TEMPLATE_ID.test(id)).sort();
    const templates = await Promise.all(ids.map((id) => this.get(id)));
    return templates.filter((t): t is Template => t !== null);
  }

  async get(id: string): Promise<Template | null> {
    const file = Object.hasOwn(this.files, id) ? this.files[id] : undefined;
    return file && TEMPLATE_ID.test(id) ? readTemplate(id, file) : null;
  }
}

async function readTemplate(id: string, file: string): Promise<Template | null> {
  const raw: unknown = await Bun.file(file).json().catch(() => undefined);
  if (raw === undefined) return null;
  const parsed = parseDiagram(raw);
  if (!parsed.ok) {
    console.warn(`template ${file} is skipped, its diagram is invalid: ${parsed.error}`);
    return null;
  }
  const description = (raw as { description?: unknown }).description;
  return { id, name: parsed.diagram.name, description: typeof description === "string" ? description : "", diagram: parsed.diagram };
}
