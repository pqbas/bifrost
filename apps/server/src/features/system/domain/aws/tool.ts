import type { CloudTool } from "../tools.js";

export const awsTool: CloudTool = {
  id: "aws",
  label: "AWS CLI",
  purpose: "Reads your AWS profiles and confirms the account before deploying.",
  install: ["brew install awscli", "then sign in with: aws login (or aws configure sso)"],
};
