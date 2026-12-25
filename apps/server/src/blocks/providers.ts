import type { CloudProvider } from "@bifrost/shared";
import { awsTerraformProvider } from "./aws/provider.js";
import type { TerraformProvider } from "./model.js";

export const TERRAFORM_PROVIDERS: Readonly<Record<CloudProvider, TerraformProvider>> = {
  aws: awsTerraformProvider,
};
