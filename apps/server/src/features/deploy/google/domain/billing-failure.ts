import { gcpBillingUrl } from "@bifrost/shared";

export const BILLING_NOT_FOUND = "UREQ_PROJECT_BILLING_NOT_FOUND";

const isBillingError = (text: string): boolean => text.includes(BILLING_NOT_FOUND);

const explanation = (project: string): string =>
  `The Google Cloud project ${project} has no active billing account, so Google refused the deploy. To link one, open ${gcpBillingUrl(project)}, choose "Link a billing account" and select an active account. Then deploy again.`;

export function explainBillingFailure(project: string, error: string, errors: readonly string[]): string | null {
  if (!errors.some(isBillingError)) return null;
  const source = errors.find((text) => `${text}\n`.startsWith(`${error}\n`));
  return source && isBillingError(source) ? explanation(project) : `${error} ${explanation(project)}`;
}
