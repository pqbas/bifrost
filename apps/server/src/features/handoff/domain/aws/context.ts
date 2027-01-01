import { awsSide } from "#server/blocks/aws/side.js";
import type { NamedNode } from "#server/features/terraform/domain/model.js";
import { physical, type Place } from "../context.js";

export type AwsTriggerKind = "http" | "alb" | "sqs" | "sns" | "eventbridge" | "s3" | "sfn" | "invoke";

export const SAMPLE_ACCOUNT = "123456789012";

export const accountText = (place: Place): string => (place.accountKnown ? place.account : "<account>");

export function arnOf(n: NamedNode, place: Place, account = accountText(place)): string {
  return awsSide(n.kind).handoff.arn(physical(n, place), place, account);
}
