import type { ProjectCloudResponse } from "@bifrost/shared";

export const isDeployed = (cloud: ProjectCloudResponse): boolean => cloud.resources > 0;

export const resourcesText = (n: number): string => `${n} ${n === 1 ? "recurso" : "recursos"}`;

export function whereText(cloud: ProjectCloudResponse): string {
  return [cloud.account && `cuenta ${cloud.account}`, cloud.region].filter(Boolean).join(" · ");
}

export function cloudTitle(cloud: ProjectCloudResponse): string {
  if (cloud.busy) return "Hay una operación de despliegue en curso";
  const where = whereText(cloud);
  return `${resourcesText(cloud.resources)} ${cloud.resources === 1 ? "desplegado" : "desplegados"} en AWS${where ? ` (${where})` : ""}`;
}
