import type { SimulatedCloud } from "#server/features/deploy/adapters/simulated-cloud.js";
import type { SimProblem } from "#server/features/deploy/adapters/simulated-terraform.js";
import { strings } from "#server/features/deploy/check/domain/json.js";
import { BILLING_NOT_FOUND } from "../domain/billing-failure.js";

const REFUSAL = `Billing must be enabled for activation of service(s) to proceed. ${BILLING_NOT_FOUND} (simulated)`;

export const simulatedBillingFailures =
  (cloud: SimulatedCloud) =>
  async (address: string): Promise<SimProblem | null> => {
    if (!address.startsWith("google_")) return null;
    const { failBilling, failBillingIn } = await cloud.content();
    if (!strings(failBilling).includes(address)) return null;
    const refused = `Error creating ${address}: googleapi: Error 400`;
    const split = { summary: `${refused} (simulated)`, detail: REFUSAL };
    if (failBillingIn === "detail") return split;
    if (failBillingIn === "text") return { ...split, text: `${split.summary}\n${REFUSAL}` };
    return { summary: `${refused}: ${REFUSAL}`, detail: "" };
  };
