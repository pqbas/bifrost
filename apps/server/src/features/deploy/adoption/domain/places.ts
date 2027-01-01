import type { CloudProvider } from "@bifrost/shared";
import type { CloudPlaces } from "#server/features/deploy/check/domain/model.js";
import type { StoredRun } from "#server/features/deploy/domain/ports.js";

type RunPlace = Pick<StoredRun, "profile" | "region" | "account" | "gcp">;

interface CloudPlace<C extends CloudProvider> {
  of(run: RunPlace): CloudPlaces[C] | null;
  same(a: CloudPlaces[C], b: CloudPlaces[C]): boolean;
}

const PLACES: { readonly [C in CloudProvider]: CloudPlace<C> } = {
  aws: {
    of: ({ profile, region, account }) => (account && region ? { profile, region, account } : null),
    same: (a, b) => a.account === b.account && a.region === b.region,
  },
  gcp: {
    of: ({ gcp }) => gcp && { project: gcp.project, region: gcp.region },
    same: (a, b) => a.project === b.project && a.region === b.region,
  },
};

export const placeOfRun = <C extends CloudProvider>(cloud: C, run: RunPlace): CloudPlaces[C] | null => PLACES[cloud].of(run);

export const isSamePlace = <C extends CloudProvider>(cloud: C, a: CloudPlaces[C], b: CloudPlaces[C]): boolean => PLACES[cloud].same(a, b);
