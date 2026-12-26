import type { ProjectCloudResponse } from "@bifrost/shared";

export const isDeployed = (cloud: ProjectCloudResponse): boolean => cloud.resources > 0;

export const resourcesText = (n: number): string => `${n} ${n === 1 ? "resource" : "resources"}`;

export function whereText(cloud: ProjectCloudResponse): string {
  return [cloud.account && `account ${cloud.account}`, cloud.region].filter(Boolean).join(" · ");
}

export function cloudTitle(cloud: ProjectCloudResponse): string {
  if (cloud.busy) return "A deploy is in progress";
  const where = whereText(cloud);
  return `${resourcesText(cloud.resources)} deployed in AWS${where ? ` (${where})` : ""}`;
}
