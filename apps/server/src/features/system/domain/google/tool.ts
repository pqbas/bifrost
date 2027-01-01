import type { CloudTool } from "../tools.js";

export const googleTool: CloudTool = {
  id: "gcloud",
  label: "Google Cloud CLI",
  purpose: "Confirms your Google account and project before deploying, and builds the images of Cloud Run.",
  install: ["brew install --cask gcloud-cli", "gcloud auth application-default login"],
};
