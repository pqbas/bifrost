import { CLOUD_PROVIDERS, maskAccount, type CloudCheckCode, type CloudCheckError, type CloudProvider } from "@bifrost/shared";
import type { CloudPlaces } from "./model.js";

export interface FailureDetail {
  binary?: string;
  reason?: string;
}

export class CloudCheckFailure extends Error {
  override readonly name = "CloudCheckFailure";

  constructor(
    readonly code: CloudCheckCode,
    readonly detail: FailureDetail = {},
  ) {
    super(code);
  }
}

const PLACE_TEXT: { readonly [C in CloudProvider]: (place: CloudPlaces[C]) => string } = {
  aws: ({ account }) => (account ? `account ${maskAccount(account)}` : "another account"),
  gcp: ({ project }) => `project ${project}`,
};

export const placeText = <C extends CloudProvider>(cloud: C, place: CloudPlaces[C]): string => PLACE_TEXT[cloud](place);

export function failureText<C extends CloudProvider>(cloud: C, { code, detail }: CloudCheckFailure, place: CloudPlaces[C] | null): string {
  const { label } = CLOUD_PROVIDERS[cloud];
  switch (code) {
    case "tool_missing":
      return `Could not run "${detail.binary ?? "terraform"}", needed to check ${label}.`;
    case "login_required":
      return `You are not signed in to ${label} or the session expired. Sign in and check again.`;
    case "wrong_account":
      return `The current credentials can't check ${label}, because this project is deployed in ${place ? placeText(cloud, place) : "another place"}.`;
    case "access_denied":
      return `The current account has no permission to read the resources in ${label}.`;
    case "no_answer":
      return `${label} did not answer. Check the connection and try again.`;
    case "check_failed":
      return `Could not check ${label}: ${detail.reason ?? "unexpected error"}.`;
  }
}

export function checkErrorOf<C extends CloudProvider>(cloud: C, err: unknown, place: CloudPlaces[C] | null): CloudCheckError {
  const failure = err instanceof CloudCheckFailure ? err : new CloudCheckFailure("check_failed");
  return { code: failure.code, message: failureText(cloud, failure, place) };
}
