import { CLOUD_PROVIDERS, type ProjectCloudResponse } from "@bifrost/shared";

export const isDeployed = (cloud: ProjectCloudResponse): boolean => cloud.resources > 0;

export const resourcesText = (n: number): string => `${n} ${n === 1 ? "resource" : "resources"}`;

export function whereText(cloud: ProjectCloudResponse): string {
  return [cloud.account && `account ${cloud.account}`, cloud.region, cloud.gcp && `project ${cloud.gcp.project}`, cloud.gcp?.region].filter(Boolean).join(" · ");
}

/** The clouds that hold the resources, for example "AWS and Google Cloud". Without a Google target they are in AWS, even if its account is unknown. */
export function cloudsText(cloud: ProjectCloudResponse): string {
  const aws = cloud.account !== null || cloud.region !== null || cloud.gcp === null;
  return [aws && CLOUD_PROVIDERS.aws.label, cloud.gcp && CLOUD_PROVIDERS.gcp.label].filter(Boolean).join(" and ");
}

export function cloudTitle(cloud: ProjectCloudResponse): string {
  if (cloud.busy) return "A deploy is in progress";
  const where = whereText(cloud);
  return `${resourcesText(cloud.resources)} deployed in ${cloudsText(cloud)}${where ? ` (${where})` : ""}`;
}
