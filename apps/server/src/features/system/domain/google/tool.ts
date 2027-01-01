import type { CloudTool } from "../tools.js";

export const googleTool: CloudTool = {
  id: "gcloud",
  label: "Google Cloud CLI",
  purpose: "Confirms your Google account and project before deploying, and builds the images of Cloud Run.",
  install: [
    { kind: "install", note: null, command: "brew install --cask gcloud-cli" },
    { kind: "sign-in", note: "Then sign in", command: "gcloud auth application-default login" },
  ],
  installUrl: "https://cloud.google.com/sdk/docs/install",
};
