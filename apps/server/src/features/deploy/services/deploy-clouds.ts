import type { CloudProvider } from "@bifrost/shared";
import { awsDeploy, type AwsDeployDeps } from "../aws/services/aws-deploy.js";
import { googleDeploy, type GoogleDeployDeps } from "../google/services/google-deploy.js";
import type { DeployCloud } from "./deploy-cloud.js";

export type DeployCloudsDeps = AwsDeployDeps & GoogleDeployDeps;
export type DeployClouds = Readonly<Record<CloudProvider, DeployCloud>>;

export const deployClouds = (deps: DeployCloudsDeps): DeployClouds => ({ aws: awsDeploy(deps), gcp: googleDeploy(deps) });
