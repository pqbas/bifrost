import { cloudsOfResources, type CloudProvider, type Deployment } from "@bifrost/shared";

export const hasResources = (deployment: Deployment | null): boolean => (deployment?.resources.length ?? 0) > 0;

export const hasResourcesIn = (deployment: Deployment | null, cloud: CloudProvider): deployment is Deployment =>
  deployment !== null && cloudsOfResources(deployment.resources).includes(cloud);
