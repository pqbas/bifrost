import { comment, str, type Item } from "../../../features/terraform/domain/hcl.js";
import { grantedBy, unusedAccessTarget } from "../../../features/terraform/domain/compute.js";
import { statement } from "../../../features/terraform/domain/iam.js";
import type { TerraformBehavior } from "../../model.js";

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

export const textractTerraform: TerraformBehavior = {
  resources: (t, n): Item[] => [comment(`Textract has no resources. Its API permissions go in the roles of: ${grantedBy(t, n)}.`)],
  warnings: unusedAccessTarget,
  outputs: () => [],
  grant: (to) => ({
    statements: [statement(`UseTextract${to.statementId}`, TEXTRACT_ACTIONS, [str("*")])],
    env: [],
    summary: "Textract API permissions (Textract has no resources of its own)",
  }),
};
