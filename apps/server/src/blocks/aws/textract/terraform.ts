import { comment, str, type Item } from "#server/features/terraform/domain/hcl.js";
import { grantedBy, unusedAccessTarget } from "#server/features/terraform/domain/aws/compute.js";
import { statement, statementIdOf } from "#server/features/terraform/domain/aws/iam.js";
import type { NamedNode, Topology } from "#server/features/terraform/domain/model.js";
import { AwsBlockTerraform, type AwsAccessGrant } from "../contract.js";
import type { Output } from "#server/blocks/contract/terraform.js";

export const TEXTRACT_ACTIONS = [
  "textract:DetectDocumentText",
  "textract:AnalyzeDocument",
  "textract:AnalyzeExpense",
  "textract:AnalyzeID",
  "textract:StartDocumentTextDetection",
  "textract:GetDocumentTextDetection",
  "textract:StartDocumentAnalysis",
  "textract:GetDocumentAnalysis",
];

class TextractTerraform extends AwsBlockTerraform {
  resources(t: Topology, n: NamedNode): Item[] {
    return [comment(`Textract has no resources. Its API permissions go in the roles of: ${grantedBy(t, n)}.`)];
  }

  outputs(): Output[] {
    return [];
  }

  override warnings(t: Topology, n: NamedNode): string[] {
    return unusedAccessTarget(t, n);
  }

  override grant(to: NamedNode): AwsAccessGrant {
    return {
      statements: [statement(`UseTextract${statementIdOf(to)}`, TEXTRACT_ACTIONS, [str("*")])],
      env: [],
      summary: "Textract API permissions (Textract has no resources of its own)",
    };
  }
}

export const textractTerraform = new TextractTerraform();
