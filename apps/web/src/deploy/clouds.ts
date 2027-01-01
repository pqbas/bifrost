import type { CloudProvider } from "@bifrost/shared";
import { awsTarget } from "./aws/target";
import { googleTarget } from "./google/target";
import type { TargetCloud } from "./target-cloud";

export const TARGET_CLOUDS: Readonly<Record<CloudProvider, TargetCloud>> = { aws: awsTarget, gcp: googleTarget };
