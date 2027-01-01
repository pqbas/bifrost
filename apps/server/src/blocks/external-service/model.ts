import type { Item, Value } from "#server/features/terraform/domain/hcl.js";
import type { NamedNode, Topology } from "#server/features/terraform/domain/model.js";
import type { AwsAccessGrant, AwsBlockHandoff } from "../aws/contract.js";
import type { EnvMeanings, SdkHints } from "../contract/handoff.js";
import type { GoogleAccessGrant } from "../google/contract.js";

export interface KeyGrant {
  /** Variable that tells the code where the key is. */
  env: [string, Value];
  /** Permission as said in the comment of the wire. */
  permission: string;
}

export interface CloudWords {
  outside: string;
  store: string;
  writer: string;
  /** What the code receives to find the secret. */
  reference: "ARN" | "name";
}

/** What each cloud supplies to keep the key of an external service. */
export interface ExternalServiceCloud<Access> {
  /** Ending of the output that tells the deploy where to write the key. */
  outputSuffix: string;
  outputValue(n: NamedNode): Value;
  outputDescription(n: NamedNode): string;
  secret(t: Topology, n: NamedNode): Item[];
  grant(to: NamedNode): KeyGrant & Access;
  unused(t: Topology, n: NamedNode): string[];
  words: CloudWords;
  handoff: { env: EnvMeanings; sdk: SdkHints | null };
}

export interface AwsExternalService extends ExternalServiceCloud<Pick<AwsAccessGrant, "statements">> {
  handoff: ExternalServiceCloud<unknown>["handoff"] & Pick<AwsBlockHandoff, "arn">;
}

export interface GoogleExternalService extends ExternalServiceCloud<Pick<GoogleAccessGrant, "roles">> {
  apis: readonly string[];
}

export interface ExternalServiceClouds {
  readonly aws: AwsExternalService;
  readonly gcp: GoogleExternalService;
}

export type ExternalServicePart = ExternalServiceClouds[keyof ExternalServiceClouds];
