import { cloudOfKind, DEFAULT_PROVIDER, type BlockKind, type CloudProvider } from "@bifrost/shared";
import { awsTerraformProvider } from "./aws/provider.js";
import { googleTerraformProvider } from "./google/provider.js";
import type { TerraformProvider } from "./model.js";

export const TERRAFORM_PROVIDERS: Readonly<Record<CloudProvider, TerraformProvider>> = {
  get aws() {
    return awsTerraformProvider;
  },
  get gcp() {
    return googleTerraformProvider;
  },
};

export const terraformProviderOf = (kind: BlockKind): TerraformProvider => TERRAFORM_PROVIDERS[cloudOfKind(kind) ?? DEFAULT_PROVIDER];
