import type { CloudDocs } from "../cloud-docs.js";
import type { Place } from "../context.js";
import { bullet, code } from "../doc-kit.js";
import { awsPermissions } from "./permissions.js";
import { arnOf } from "./context.js";

function regionText(place: Place): string {
  return place.regionKnown ? code(place.region) : `${code(place.region)} by default, or the one you pick when deploying`;
}

export const awsDocs: CloudDocs = {
  location: (n, place) => {
    const arn = arnOf(n, place);
    return [...(arn ? [bullet("ARN", code(arn))] : []), bullet("Region", regionText(place))];
  },
  permissions: awsPermissions,
  permissionNoun: "IAM permissions",
  regionLine: (place, alone) =>
    `- **${alone ? "Region" : "AWS region"}:** ${"`"}${place.region}${"`"}${place.regionKnown ? "" : " by default, or the one picked when deploying"}.`,
};
