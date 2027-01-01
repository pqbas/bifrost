import type { CloudTool } from "../tools.js";

export const awsTool: CloudTool = {
  id: "aws",
  label: "AWS CLI",
  purpose: "Reads your AWS profiles and confirms the account before deploying.",
  install: [
    { kind: "install", note: null, command: "brew install awscli" },
    { kind: "sign-in", note: "Then sign in", command: "aws login" },
    { kind: "sign-in", note: "Or sign in with IAM Identity Center", command: "aws configure sso" },
  ],
  installUrl: "https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html",
};
