import { bucketNameLimits, fitName, fittedDerivedName, hashedName, physicalNameOverride, topicNameLimits } from "@bifrost/shared";
import { raw, str, type Value } from "../hcl.js";
import type { Connection, NamedNode, Topology } from "../model.js";

export const GCP_PROJECT: Value = raw("var.gcp_project");
export const GCP_REGION: Value = raw("var.gcp_region");
export const PROJECT_REF = "${var.gcp_project}";
export const REGION_REF = "${var.gcp_region}";

/** Terraform name of the resources that belong to the project and not to a block. No block identifier has a double underscore. */
export const SHARED = "bifrost__build";

const ACCOUNT_MIN = 6;
const ACCOUNT_MAX = 30;
const BUILD_ENDING = "-build";

/** Only the build account may end in -build, so any other name with that ending gets a hash after it. */
const freeOfBuildEnding = (name: string): string => (name.endsWith(BUILD_ENDING) ? `${name}s` : name);

export const accountId = (t: Topology, n: NamedNode): string => fittedDerivedName(t.project, n.tfName, { min: ACCOUNT_MIN, max: ACCOUNT_MAX, adapt: freeOfBuildEnding });

export function buildAccountId(project: string): string {
  const room = ACCOUNT_MAX - BUILD_ENDING.length;
  return `${project.length <= room ? project : hashedName(project, room)}${BUILD_ENDING}`;
}

export const buildRepositoryId = (project: string): string => fitName(`${project}${BUILD_ENDING}`, { max: 63 });

export const bucketName = (n: NamedNode): Value => str(physicalNameOverride(n.node.properties) ? n.resourceName : `${PROJECT_REF}-${n.resourceName}`);

/** The double hyphen keeps it apart from the bucket of a block called "build". */
export const buildBucketName = (project: string): Value => str(`${PROJECT_REF}-${fitName(`${project}-${BUILD_ENDING}`, bucketNameLimits)}`);

export const subscriptionName = (t: Topology, c: Connection): string => fitName(`${t.project}-${c.tfName.replace(/_/g, "-")}`, topicNameLimits);

const SECRET_ID_MAX = 255;

/** Secret of a part of a block. The double hyphen keeps it apart from the secret of any other block. */
export const partSecretId = (t: Topology, n: NamedNode, part: string): string => fitName(`${t.project}-${n.tfName.replace(/_/g, "-")}--${part}`, { max: SECRET_ID_MAX });

export const secretIdOf = (t: Topology, n: NamedNode): string =>
  (physicalNameOverride(n.node.properties) ?? fittedDerivedName(t.project, n.tfName, { max: SECRET_ID_MAX })).replace(/[^A-Za-z0-9_-]/g, "-").slice(0, SECRET_ID_MAX);
