import type { CloudProvider } from "@bifrost/shared";
import { awsRules } from "../aws/domain/rules.js";
import { googleRules } from "../google/domain/rules.js";
import type { CloudRules } from "./cloud-rules.js";
import type { CloudTargets, StoredRun } from "./ports.js";

export const CLOUD_RULES: { readonly [C in CloudProvider]: CloudRules<C> } = { aws: awsRules, gcp: googleRules };

export const targetsOf = (run: StoredRun): CloudTargets => ({ aws: CLOUD_RULES.aws.targetOf(run), gcp: CLOUD_RULES.gcp.targetOf(run) });
