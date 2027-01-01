import { expect, test } from "bun:test";
import { explainBillingFailure } from "../../../../src/features/deploy/google/domain/billing-failure.js";

const BILLING = "Error creating a\nBilling must be enabled. UREQ_PROJECT_BILLING_NOT_FOUND";
const OTHER = "quota exceeded\nAsk for more.";
const EXPLANATION =
  'The Google Cloud project shop-dev has no active billing account, so Google refused the deploy. To link one, open https://console.cloud.google.com/billing/linkedaccount?project=shop-dev, choose "Link a billing account" and select an active account. Then deploy again.';

test.each<[string, string, string[], string | null]>([
  ["a billing error is replaced", "Error creating a", [BILLING, OTHER, BILLING], EXPLANATION],
  ["another error stays before the explanation", "quota exceeded", [OTHER, BILLING], `quota exceeded ${EXPLANATION}`],
  ["the code can be in a later line", "Error creating b", [OTHER, `Error creating b\nError 400\n${BILLING}`], EXPLANATION],
  ["without a billing error there is nothing to explain", "quota exceeded", [OTHER], null],
])("%s", (_, error, errors, expected) => {
  expect(explainBillingFailure("shop-dev", error, errors)).toBe(expected);
});
