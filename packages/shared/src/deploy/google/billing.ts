export type GcpBilling = "active" | "missing" | "unchecked";

export interface GcpBillingResponse {
  project: string;
  billing: GcpBilling;
}

export const gcpBillingUrl = (project: string): string => `https://console.cloud.google.com/billing/linkedaccount?project=${project}`;
