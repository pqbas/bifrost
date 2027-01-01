import type { CloudDocs } from "../cloud-docs.js";
import type { Place } from "../context.js";
import { bullet, code } from "../doc-kit.js";
import { googlePermissions } from "./permissions.js";

function googleRegionText(place: Place): string {
  return place.gcpRegionKnown ? code(place.gcpRegion) : `${code(place.gcpRegion)} by default, or the one you pick when deploying`;
}

export const googleDocs: CloudDocs = {
  location: (_n, place) => [bullet("Region", googleRegionText(place))],
  permissions: googlePermissions,
  permissionNoun: "IAM roles",
  regionLine: (place) => `- **Google Cloud region:** ${googleRegionText(place)}.`,
};
