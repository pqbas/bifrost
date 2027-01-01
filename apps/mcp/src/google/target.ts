import { CLOUD_PROVIDERS, type DeploySettings, type GcpTarget } from "@bifrost/shared";

export const gcpTargetText = ({ project, region }: GcpTarget): string => `Google Cloud project ${project}, region ${region}`;

export const gcpTargetLine = ({ gcp }: Pick<DeploySettings, "gcp">): string =>
  gcp ? `${gcpTargetText(gcp)}.` : `${CLOUD_PROVIDERS.gcp.label}, with no project chosen yet. The user chooses it in the Deploy dialog.`;
