import { cloudOfResourceType, isAdoptableType, type AdoptedResource, type CloudProvider, type TerraformFile } from "@bifrost/shared";
import { untilAborted } from "#server/shared/abort.js";
import { CloudCheckFailure } from "#server/features/deploy/check/domain/failures.js";
import { projectSlugIn } from "#server/features/deploy/check/domain/generated-names.js";
import type { JsonRecord } from "#server/features/deploy/check/domain/json.js";
import type { CloudPlaces, ExpectedResource, StateResource } from "#server/features/deploy/check/domain/model.js";
import type { CloudReaders, TrackedState } from "#server/features/deploy/check/domain/ports.js";
import type { DeployWorkspace, StoredRun } from "#server/features/deploy/domain/ports.js";
import type { ConflictingResource } from "../domain/adoption.js";
import { placeOfRun } from "../domain/places.js";
import type { NamedResource, OwnershipQuery, OwnershipReaders } from "../domain/ports.js";
import { isCandidate, judge, provesCreation } from "../domain/proof.js";
import { unreadableDetail, type Rejection } from "../domain/texts.js";

const READ_TIMEOUT_MS = 30_000;

export interface OwnershipProofDeps {
  readers: CloudReaders;
  ownership: OwnershipReaders;
  trackedState: TrackedState;
  workspace: DeployWorkspace;
  timeoutMs?: number | undefined;
}

export interface ProofRequest {
  projectId: string;
  folder: string;
  run: StoredRun;
  resources: readonly AdoptedResource[];
}

export type RejectionsByAddress = ReadonlyMap<string, Rejection>;

interface Evidence extends Omit<ProofRequest, "resources"> {
  slug: string | null;
  inState: readonly StateResource[];
  readEarlierRunsOnce: () => Promise<StoredRun[]>;
}

function once<T>(read: () => Promise<T>): () => Promise<T> {
  let reading: Promise<T> | null = null;
  return () => (reading ??= read());
}

const isTwin = (a: AdoptedResource, b: AdoptedResource): boolean => a.address !== b.address && a.type === b.type && a.name !== null && a.name === b.name;

export class OwnershipProof {
  constructor(private readonly deps: OwnershipProofDeps) {}

  async trackedAddresses(folder: string): Promise<Set<string>> {
    return new Set((await this.deps.trackedState.read(folder)).map((r) => r.address));
  }

  async resourcesOf(folder: string, run: StoredRun, addresses: readonly string[]): Promise<ConflictingResource[]> {
    const files = await this.deps.workspace.readRunFiles(folder, run.id);
    const names = new Map(run.clouds.flatMap((cloud) => this.expectedIn(cloud, files, run)).flatMap((e): Array<[string, string]> => (e.prefix ? [] : [[e.address, e.name]])));
    return [...addresses].sort().flatMap((address) => {
      const planned = run.plan?.resources.find((r) => r.address === address);
      const cloud = planned && cloudOfResourceType(planned.type);
      return planned && cloud ? [{ address, type: planned.type, cloud, name: names.get(address) ?? null, nodeIds: [...planned.nodeIds] }] : [];
    });
  }

  async rejections({ projectId, folder, run, resources }: ProofRequest, signal: AbortSignal): Promise<RejectionsByAddress> {
    const { workspace, trackedState } = this.deps;
    const [files, inState] = await Promise.all([workspace.readRunFiles(folder, run.id), trackedState.read(folder)]);
    signal.throwIfAborted();
    const evidence: Evidence = { projectId, folder, run, slug: projectSlugIn(files), inState, readEarlierRunsOnce: once(() => workspace.listRuns(folder)) };
    const results = await Promise.all(
      resources.map(async (r) => {
        const hasTwin = resources.some((other) => isTwin(r, other));
        return { address: r.address, rejection: await this.rejectionOf(r.cloud, r, hasTwin, evidence, signal) };
      }),
    );
    return new Map(results.flatMap(({ address, rejection }): Array<[string, Rejection]> => (rejection ? [[address, rejection]] : [])));
  }

  private async rejectionOf<C extends CloudProvider>(cloud: C, { address, type, name }: AdoptedResource, hasTwin: boolean, evidence: Evidence, signal: AbortSignal): Promise<Rejection | null> {
    if (!isAdoptableType(type)) return { reason: "unsupported_type" };
    const place = placeOfRun(cloud, evidence.run);
    if (name === null || !place) return { reason: "not_proven" };
    const resource: NamedResource = { type, name };
    const id = this.deps.ownership[cloud].stateId(resource, place);
    const isAtAnotherAddress = evidence.inState.some((r) => r.type === type && r.address !== address && r.ids.includes(id));
    if (hasTwin || isAtAnotherAddress) return { reason: "already_tracked" };

    let tags: JsonRecord | null;
    try {
      tags = await this.tagsOf(cloud, { ...resource, projectId: evidence.projectId, address, place }, signal);
    } catch (err) {
      signal.throwIfAborted();
      return { reason: "unreadable", detail: unreadableDetail(err) };
    }
    if (!tags) return { reason: "not_found" };
    const verdict = judge({ cloud, tags, projectId: evidence.projectId, slug: evidence.slug });
    if (verdict === "adoptable") return null;
    if (verdict !== "needs_earlier_run") return { reason: verdict };
    return (await this.isProvenByEarlierRun(cloud, resource, place, evidence)) ? null : { reason: "not_proven" };
  }

  private async tagsOf<C extends CloudProvider>(cloud: C, query: OwnershipQuery<C>, signal: AbortSignal): Promise<JsonRecord | null> {
    const limit = new AbortController();
    const timer = setTimeout(() => limit.abort(), this.deps.timeoutMs ?? READ_TIMEOUT_MS);
    const either = AbortSignal.any([signal, limit.signal]);
    try {
      return await untilAborted(this.deps.ownership[cloud].readTags(query, either), either);
    } catch (err) {
      throw limit.signal.aborted ? new CloudCheckFailure("no_answer") : err;
    } finally {
      clearTimeout(timer);
    }
  }

  private async isProvenByEarlierRun<C extends CloudProvider>(cloud: C, resource: NamedResource, place: CloudPlaces[C], { folder, run, readEarlierRunsOnce }: Evidence): Promise<boolean> {
    const candidates = (await readEarlierRunsOnce()).filter((r) => isCandidate(cloud, r, run.id, place));
    for (const earlier of candidates) {
      const files = await this.deps.workspace.readRunFiles(folder, earlier.id);
      if (provesCreation(earlier, this.deps.readers[cloud].expected(files, place), resource)) return true;
    }
    return false;
  }

  private expectedIn<C extends CloudProvider>(cloud: C, files: readonly TerraformFile[], run: StoredRun): ExpectedResource[] {
    const place = placeOfRun(cloud, run);
    return place ? this.deps.readers[cloud].expected(files, place) : [];
  }
}
