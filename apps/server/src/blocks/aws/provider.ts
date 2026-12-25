import { attr, block, obj, raw, str } from "../../features/terraform/domain/hcl.js";
import type { TerraformProvider } from "../model.js";

export const awsTerraformProvider: TerraformProvider = {
  requiredProvider: ["aws", obj([["source", str("hashicorp/aws")], ["version", str("~> 6.0")]])],
  providerBlock: block("provider", ["aws"], [
    attr("region", raw("var.aws_region")),
    block("default_tags", [], [attr("tags", obj([["Project", raw("var.project")], ["ManagedBy", str("bifrost")]]))]),
  ]),
  variables: [
    block("variable", ["aws_region"], [attr("description", str("AWS region to deploy to.")), attr("type", raw("string")), attr("default", str("us-east-1"))]),
  ],
};
