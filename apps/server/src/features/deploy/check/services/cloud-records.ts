import { cloudsOfResources, type CloudProvider, type Deployment, type DeploySettings } from "@bifrost/shared";
import { configKeyOf } from "#server/features/deploy/domain/addresses.js";
import { targetsOf } from "#server/features/deploy/domain/clouds.js";
import { hasResourcesIn } from "#server/features/deploy/domain/deployment.js";
import type { DeployWorkspace, StoredRun } from "#server/features/deploy/domain/ports.js";
import { DEFAULT_SETTINGS } from "#server/features/deploy/domain/rules.js";
import { declaredIn } from "../domain/declared.js";
import type { CloudPlaces, CloudRecord, DeclaredResource, StateResource, TrackedResource } from "../domain/model.js";
import type { TrackedState } from "../domain/ports.js";

export interface PlaceSources {
  record: CloudRecord;
  deployment: Deployment | null;
  settings: DeploySettings;
}

const PLACES: { readonly [C in CloudProvider]: (sources: PlaceSources) => CloudPlaces[C] | null } = {
  aws: ({ record, deployment, settings }) => {
    const { profile, region } = settings;
    if (hasResourcesIn(deployment, "aws") && deployment.region) return { profile, region: deployment.region, account: deployment.account };
    const last = record.clouds.aws;
    return last?.account ? { profile, region: last.region, account: last.account } : { profile, region, account: "" };
  },
  gcp: ({ record, deployment, settings }) => {
    const target = (hasResourcesIn(deployment, "gcp") ? deployment.gcp : null) ?? record.clouds.gcp ?? settings.gcp;
    return target && { project: target.project, region: target.region };
  },
};

export const placeOf = <C extends CloudProvider>(cloud: C, sources: PlaceSources): CloudPlaces[C] | null => PLACES[cloud](sources);

export function withOwners(resources: readonly StateResource[], deployment: Deployment | null, declared: readonly DeclaredResource[]): TrackedResource[] {
  const owners = new Map<string, Set<string>>();
  for (const { address, nodeIds } of [...(deployment?.resources ?? []), ...declared]) {
    const key = configKeyOf(address);
    const known = owners.get(key) ?? new Set();
    for (const id of nodeIds) known.add(id);
    owners.set(key, known);
  }
  return resources.map((r) => ({ ...r, nodeIds: [...(owners.get(configKeyOf(r.address)) ?? [])] }));
}

const reachedApply = (run: StoredRun): boolean => run.status === "succeeded" || run.steps.some((s) => s.id === "apply" && s.startedAt !== null);

function cloudsOfRun(run: StoredRun): CloudRecord["clouds"] {
  const { aws, gcp } = targetsOf(run);
  return {
    ...(aws ? { aws: { account: run.account, region: aws.region } } : {}),
    ...(gcp ? { gcp: { account: run.gcp?.account ?? "", ...gcp } } : {}),
  };
}

const CLOUD_FROM_SETTINGS: { readonly [C in CloudProvider]: (settings: DeploySettings) => Pick<CloudRecord["clouds"], C> } = {
  aws: ({ region }) => ({ aws: { account: "", region } }),
  gcp: ({ gcp }) => (gcp ? { gcp: { account: "", ...gcp } } : {}),
};

const cloudsFromSettings = (tracked: readonly TrackedResource[], settings: DeploySettings): CloudRecord["clouds"] =>
  Object.assign({}, ...cloudsOfResources(tracked).map((cloud) => CLOUD_FROM_SETTINGS[cloud](settings)));

const cloudsOfDeployment = (deployment: Deployment | null): CloudRecord["clouds"] => ({
  ...(deployment?.region ? { aws: { account: deployment.account, region: deployment.region } } : {}),
  ...(deployment?.gcp ? { gcp: deployment.gcp } : {}),
});

export class CloudRecords {
  constructor(
    private readonly workspace: DeployWorkspace,
    private readonly state?: TrackedState,
  ) {}

  async read(folder: string): Promise<CloudRecord | null> {
    return (await this.workspace.readCloudRecord(folder)) ?? this.rebuiltFromRuns(folder);
  }

  async deployCreated(folder: string, run: StoredRun): Promise<void> {
    await this.update(folder, (record) => ({ ...record, clouds: { ...record.clouds, ...cloudsOfRun(run) } }));
  }

  async accountKnown(folder: string, run: StoredRun): Promise<void> {
    await this.deployCreated(folder, run);
  }

  async applyReached(folder: string, run: StoredRun): Promise<void> {
    const declared = await this.declaredOf(folder, run);
    await this.update(folder, (record) => ({ ...record, declared }));
  }

  async destroyed(folder: string): Promise<void> {
    await this.update(folder, (record) => ({ ...record, declared: [] }));
  }

  async declaredOf(folder: string, run: StoredRun): Promise<DeclaredResource[]> {
    return run.declared ?? declaredIn(await this.workspace.readRunFiles(folder, run.id), run.index ?? {});
  }

  private async update(folder: string, change: (record: CloudRecord) => CloudRecord): Promise<void> {
    await this.workspace.writeCloudRecord(folder, change((await this.read(folder)) ?? { clouds: {}, declared: [] }));
  }

  private async rebuiltFromRuns(folder: string): Promise<CloudRecord | null> {
    const [newestFirst, deployment, settings, inState] = await Promise.all([
      this.workspace.listRuns(folder),
      this.workspace.readDeployment(folder),
      this.workspace.readSettings(folder),
      this.state?.read(folder).catch(() => []) ?? [],
    ]);
    const deploys = newestFirst.filter((r) => r.kind === "deploy");
    if (!deploys.length && !deployment && !inState.length) return null;

    const resources = inState.length ? inState : (deployment?.resources ?? []).map(({ address, type }) => ({ address, type, ids: [] }));
    const tracked = withOwners(resources, deployment, []);
    const oldestFirst = deploys.map(cloudsOfRun).reverse();
    const clouds: CloudRecord["clouds"] = Object.assign({}, cloudsFromSettings(tracked, settings ?? DEFAULT_SETTINGS), cloudsOfDeployment(deployment), ...oldestFirst);
    return { clouds, declared: await this.lastDeclared(folder, newestFirst, tracked) };
  }

  private async lastDeclared(folder: string, newestFirst: readonly StoredRun[], tracked: readonly TrackedResource[]): Promise<DeclaredResource[]> {
    const last = newestFirst.find((r) => (r.kind === "destroy" ? r.status === "succeeded" : reachedApply(r)));
    if (last?.kind === "destroy") return [];
    const declared = last ? await this.declaredOf(folder, last) : [];
    return declared.length ? declared : tracked.map(({ address, type, nodeIds }) => ({ address: configKeyOf(address), type, nodeIds, sets: [] }));
  }
}
