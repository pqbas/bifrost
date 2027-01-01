import { randomInt } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import { dirname } from "node:path";
import { cloudOfResourceType, type CloudProvider } from "@bifrost/shared";
import { writeFileAtomically } from "../../../storage/project-folders.js";
import { resolveName } from "../check/domain/generated-names.js";
import { isRecord, records, strings, text, type JsonRecord } from "../check/domain/json.js";
import type { ScannedResource } from "../check/domain/scan.js";
import { MANAGED_BY_BIFROST, OWNERSHIP_TAGS } from "../domain/ownership-tags.js";

const ACCESS_STATES = ["ready", "missing", "logged-out", "expired", "other-account", "denied", "no-answer", "failed", "wait"] as const;
export type SimulatedAccess = (typeof ACCESS_STATES)[number];

const TAGS_READINGS = ["failed", "missing", "wait"] as const;
const ADOPT_PLAN_CHANGES = ["delete", "replace", "omit", "fail"] as const;
const RETRY_FAILURES = ["conflict", "failed", "wait"] as const;
const CREATION_TROUBLES_STRONGEST_FIRST = ["failCreate", "loseCreate", "waitCreate"] as const;
export type TagsReading = (typeof TAGS_READINGS)[number];
export type AdoptPlanChange = (typeof ADOPT_PLAN_CHANGES)[number];
export type RetryFailure = (typeof RETRY_FAILURES)[number];
export type CreationTrouble = (typeof CREATION_TROUBLES_STRONGEST_FIRST)[number];

export interface SimulatedIdentity {
  type: string;
  name: string;
}

export interface SimulatedResource extends SimulatedIdentity {
  tags: JsonRecord;
  changed: boolean;
}

export interface SimulatedProject {
  id: string;
  slug: string;
}

export interface NewSimulatedResource extends SimulatedIdentity {
  address: string;
}

const GENERATED_DIGITS = 26;
const NO_DIGITS = "0".repeat(GENERATED_DIGITS);
const INVALID_FILE = "The file of BIFROST_SIMULATED_CLOUD_FILE is not valid JSON.";
const UNREADABLE_FILE = "The file of BIFROST_SIMULATED_CLOUD_FILE can't be read.";

const isMissing = (err: unknown): boolean => err instanceof Error && "code" in err && err.code === "ENOENT";
const randomDigits = (): string => Array.from({ length: GENERATED_DIGITS }, () => randomInt(10)).join("");
const typeOfAddress = (address: string): string => address.split(".")[0] ?? "";
const hasGeneratedEnd = (type: string): boolean => type === "aws_s3_bucket";

export function fixedSimulatedName({ type, expressions }: Pick<ScannedResource, "type" | "expressions">): string | null {
  const writtenByPerson = hasGeneratedEnd(type) ? expressions.get("bucket") : undefined;
  return writtenByPerson === undefined ? null : resolveName(writtenByPerson, {});
}

export function simulatedNameParts(address: string): { type: string; name: string; prefix: boolean } {
  const type = typeOfAddress(address);
  const base = address.slice(type.length + 1).replaceAll("_", "-");
  return hasGeneratedEnd(type) ? { type, name: `${base}-`, prefix: true } : { type, name: base, prefix: false };
}

function nameWith(digits: () => string, address: string): string {
  const { name, prefix } = simulatedNameParts(address);
  return prefix ? `${name}${digits()}` : name;
}

export const newSimulatedName = (address: string): string => nameWith(randomDigits, address);
export const defaultSimulatedName = (address: string): string => nameWith(() => NO_DIGITS, address);

export const sameResource = (a: SimulatedIdentity, b: SimulatedIdentity): boolean => a.type === b.type && a.name === b.name;

function tagsFor(type: string, project: SimulatedProject): JsonRecord {
  const cloud = cloudOfResourceType(type);
  if (!cloud) return {};
  const keys = OWNERSHIP_TAGS[cloud];
  return { [keys.managed]: MANAGED_BY_BIFROST, [keys.slug]: project.slug, [keys.id]: project.id };
}

export function belongsTo(projectId: string, { type, tags }: SimulatedResource): boolean {
  const cloud = cloudOfResourceType(type);
  return cloud !== null && tags[OWNERSHIP_TAGS[cloud].managed] === MANAGED_BY_BIFROST && tags[OWNERSHIP_TAGS[cloud].id] === projectId;
}

function identityOf(entry: JsonRecord): SimulatedIdentity | null {
  const address = text(entry.address);
  const type = text(entry.type) || typeOfAddress(address);
  const name = text(entry.name) || (address ? defaultSimulatedName(address) : "");
  return type && name ? { type, name } : null;
}

function resourceOf(entry: JsonRecord): SimulatedResource[] {
  const identity = identityOf(entry);
  return identity ? [{ ...identity, tags: isRecord(entry.tags) ? entry.tags : {}, changed: entry.changed === true }] : [];
}

const isEntryOf =
  (resource: SimulatedIdentity) =>
  (entry: unknown): boolean => {
    const identity = isRecord(entry) ? identityOf(entry) : null;
    return identity !== null && sameResource(identity, resource);
  };

export class SimulatedCloud {
  private memory: JsonRecord = {};
  private last: Promise<unknown> = Promise.resolve();

  constructor(private readonly file: string | null = null) {}

  content(): Promise<JsonRecord> {
    return this.inSeries(() => this.load());
  }

  async resources(projectId: string): Promise<SimulatedResource[] | null> {
    const entries = this.entriesOf(await this.inSeries(() => this.load()), projectId);
    return entries && records(entries).flatMap(resourceOf);
  }

  async access(cloud: CloudProvider): Promise<SimulatedAccess> {
    const { access } = await this.inSeries(() => this.load());
    const value = isRecord(access) ? access[cloud] : undefined;
    return ACCESS_STATES.find((state) => state === value) ?? "ready";
  }

  async creationTrouble(address: string): Promise<CreationTrouble | null> {
    const content = await this.inSeries(() => this.load());
    return CREATION_TROUBLES_STRONGEST_FIRST.find((trouble) => strings(content[trouble]).includes(address)) ?? null;
  }

  async failsPlan(): Promise<boolean> {
    return (await this.inSeries(() => this.load())).failPlan === true;
  }

  async failsDelete(address: string): Promise<boolean> {
    return strings((await this.inSeries(() => this.load())).failDelete).includes(address);
  }

  async tagsReading(address: string): Promise<TagsReading | null> {
    return (await this.valuesByAddress("readTags", TAGS_READINGS)).get(address) ?? null;
  }

  adoptPlanChanges(): Promise<Map<string, AdoptPlanChange>> {
    return this.valuesByAddress("adoptPlan", ADOPT_PLAN_CHANGES);
  }

  async retryFailure(address: string): Promise<RetryFailure | null> {
    return (await this.valuesByAddress("failRetry", RETRY_FAILURES)).get(address) ?? null;
  }

  startWith(project: SimulatedProject, resources: readonly NewSimulatedResource[]): Promise<void> {
    return this.change(project.id, (entries) => entries ?? resources.map((r) => this.entryFor(project, r)));
  }

  add(project: SimulatedProject, resource: NewSimulatedResource): Promise<void> {
    return this.change(project.id, (entries) => [...(entries ?? []), this.entryFor(project, resource)]);
  }

  remove(projectId: string, resource: SimulatedIdentity): Promise<void> {
    return this.change(projectId, (entries) => (entries ?? []).filter((entry) => !isEntryOf(resource)(entry)));
  }

  restore(projectId: string, resource: SimulatedIdentity): Promise<void> {
    const withoutChange = (entry: unknown): unknown => {
      if (!isRecord(entry) || !isEntryOf(resource)(entry)) return entry;
      const { changed: _changed, ...rest } = entry;
      return rest;
    };
    return this.change(projectId, (entries) => (entries ?? []).map(withoutChange));
  }

  adopt(project: SimulatedProject, resource: SimulatedIdentity): Promise<void> {
    const asDeployed = (entry: unknown): unknown => {
      if (!isRecord(entry) || !isEntryOf(resource)(entry)) return entry;
      const { changed: _changed, ...rest } = entry;
      return { ...rest, tags: tagsFor(resource.type, project) };
    };
    return this.change(project.id, (entries) => (entries ?? []).map(asDeployed));
  }

  private async valuesByAddress<T extends string>(key: string, known: readonly T[]): Promise<Map<string, T>> {
    const values = (await this.inSeries(() => this.load()))[key];
    return new Map(
      Object.entries(isRecord(values) ? values : {}).flatMap(([address, value]): Array<[string, T]> => {
        const found = known.find((k) => k === value);
        return found ? [[address, found]] : [];
      }),
    );
  }

  private entryFor(project: SimulatedProject, { address, type, name }: NewSimulatedResource): JsonRecord {
    return { address, type, name, tags: tagsFor(type, project) };
  }

  private entriesOf({ projects }: JsonRecord, projectId: string): unknown[] | null {
    const entries = isRecord(projects) && Object.hasOwn(projects, projectId) ? projects[projectId] : null;
    return Array.isArray(entries) ? entries : null;
  }

  private change(projectId: string, update: (entries: unknown[] | null) => unknown[]): Promise<void> {
    return this.inSeries(async () => {
      const content = await this.load();
      const projects = isRecord(content.projects) ? content.projects : {};
      await this.save({ ...content, projects: { ...projects, [projectId]: update(this.entriesOf(content, projectId)) } });
    });
  }

  private inSeries<T>(work: () => Promise<T>): Promise<T> {
    const next = this.last.then(work);
    this.last = next.catch(() => undefined);
    return next;
  }

  private async load(): Promise<JsonRecord> {
    if (!this.file) return this.memory;
    const content = await readFile(this.file, "utf8").catch((err: unknown) => {
      if (isMissing(err)) return "";
      throw new Error(UNREADABLE_FILE);
    });
    if (!content.trim()) return {};
    let parsed: unknown;
    try {
      parsed = JSON.parse(content);
    } catch {
      throw new Error(INVALID_FILE);
    }
    if (!isRecord(parsed)) throw new Error(INVALID_FILE);
    return parsed;
  }

  private async save(content: JsonRecord): Promise<void> {
    if (!this.file) {
      this.memory = content;
      return;
    }
    await mkdir(dirname(this.file), { recursive: true });
    await writeFileAtomically(this.file, JSON.stringify(content, null, 2) + "\n");
  }
}
